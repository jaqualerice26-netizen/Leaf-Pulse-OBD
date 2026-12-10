#include <jni.h>
#include <algorithm>
#include <cstring>
#include <mutex>
#include <string>
#include <vector>
#include <android/log.h>

#ifdef LEAFPULSE_HAS_LLAMA
#include "llama.h"
#endif

#define LP_TAG "LeafPulseLlamaJNI"
#define LOGI(...) __android_log_print(ANDROID_LOG_INFO, LP_TAG, __VA_ARGS__)
#define LOGE(...) __android_log_print(ANDROID_LOG_ERROR, LP_TAG, __VA_ARGS__)

namespace {
std::mutex g_llama_mutex;
#ifdef LEAFPULSE_HAS_LLAMA
struct LeafLlamaHandle {
    llama_model* model = nullptr;
    llama_context* ctx = nullptr;
    const llama_vocab* vocab = nullptr;
    int n_ctx = 2048;
    int n_batch = 512;
};

static bool ends_with(const std::string& str, const std::string& suffix) {
    if (suffix.size() > str.size()) return false;
    return std::memcmp(str.data() + str.size() - suffix.size(), suffix.data(), suffix.size()) == 0;
}
#endif
}

extern "C" {

JNIEXPORT jlong JNICALL
Java_com_leafpulse_obd_LocalLlmPlugin_nativeLoadModel(
        JNIEnv* env, jclass, jstring jPath, jint nCtx, jint nThreads) {
    std::lock_guard<std::mutex> lock(g_llama_mutex);
#ifdef LEAFPULSE_HAS_LLAMA
    if (!jPath) return 0;
    const char* path = env->GetStringUTFChars(jPath, nullptr);
    if (!path) return 0;
    std::string model_path(path);
    env->ReleaseStringUTFChars(jPath, path);

    llama_backend_init();

    llama_model_params mparams = llama_model_default_params();
    mparams.load_mode = LLAMA_LOAD_MODE_MMAP;

    llama_model* model = llama_model_load_from_file(model_path.c_str(), mparams);
    if (!model) {
        LOGE("Failed to load GGUF model: %s", model_path.c_str());
        return 0;
    }

    const llama_vocab* vocab = llama_model_get_vocab(model);
    if (!vocab) {
        LOGE("Failed to retrieve vocab from model");
        llama_model_free(model);
        return 0;
    }

    int safe_ctx = std::max(512, std::min(4096, static_cast<int>(nCtx)));
    int safe_threads = std::max(2, std::min(6, static_cast<int>(nThreads)));

    llama_context_params cparams = llama_context_default_params();
    cparams.n_ctx = static_cast<uint32_t>(safe_ctx);
    cparams.n_batch = 512;
    cparams.n_ubatch = 256;
    cparams.n_threads = safe_threads;
    cparams.n_threads_batch = safe_threads;

    llama_context* ctx = llama_init_from_model(model, cparams);
    if (!ctx) {
        LOGE("Failed to create llama_context");
        llama_model_free(model);
        return 0;
    }

    auto* handle = new LeafLlamaHandle();
    handle->model = model;
    handle->ctx = ctx;
    handle->vocab = vocab;
    handle->n_ctx = safe_ctx;
    handle->n_batch = static_cast<int>(cparams.n_batch);
    LOGI("Loaded GGUF model (n_ctx=%d, n_threads=%d)", safe_ctx, safe_threads);
    return reinterpret_cast<jlong>(handle);
#else
    (void)env; (void)jPath; (void)nCtx; (void)nThreads;
    return 0;
#endif
}

JNIEXPORT jstring JNICALL
Java_com_leafpulse_obd_LocalLlmPlugin_nativeInfer(
        JNIEnv* env,
        jclass,
        jlong ctxPtr,
        jstring jPrompt,
        jint maxTokens,
        jfloat temperature,
        jfloat topP,
        jint topK,
        jfloat presencePenalty) {
    std::lock_guard<std::mutex> lock(g_llama_mutex);
#ifdef LEAFPULSE_HAS_LLAMA
    if (ctxPtr == 0 || !jPrompt) return env->NewStringUTF("");
    auto* handle = reinterpret_cast<LeafLlamaHandle*>(ctxPtr);
    if (!handle || !handle->ctx || !handle->model || !handle->vocab) {
        return env->NewStringUTF("");
    }

    const char* raw_prompt = env->GetStringUTFChars(jPrompt, nullptr);
    if (!raw_prompt) return env->NewStringUTF("");
    std::string prompt_str(raw_prompt);
    env->ReleaseStringUTFChars(jPrompt, raw_prompt);

    if (prompt_str.empty()) return env->NewStringUTF("");

    // Reset KV / recurrent memory cleanly before each independent prompt turn
    llama_memory_clear(llama_get_memory(handle->ctx), true);

    // Tokenize with parse_special=true so Qwen3 <|im_start|>, <|im_end|>, </think> map to special IDs
    int req = -llama_tokenize(
            handle->vocab,
            prompt_str.c_str(),
            static_cast<int32_t>(prompt_str.size()),
            nullptr,
            0,
            false,
            true);
    if (req <= 0) {
        LOGE("Tokenize size check failed: %d", req);
        return env->NewStringUTF("");
    }

    std::vector<llama_token> tokens(static_cast<size_t>(req));
    int n_tok = llama_tokenize(
            handle->vocab,
            prompt_str.c_str(),
            static_cast<int32_t>(prompt_str.size()),
            tokens.data(),
            static_cast<int32_t>(tokens.size()),
            false,
            true);
    if (n_tok <= 0) {
        LOGE("Tokenize fill failed: %d", n_tok);
        return env->NewStringUTF("");
    }
    tokens.resize(static_cast<size_t>(n_tok));

    int gen_budget = std::max(32, std::min(512, static_cast<int>(maxTokens)));
    if (n_tok >= handle->n_ctx - 32) {
        int keep = std::max(128, handle->n_ctx - gen_budget - 32);
        if (keep < n_tok) {
            tokens.erase(tokens.begin(), tokens.begin() + (n_tok - keep));
            n_tok = static_cast<int>(tokens.size());
        }
    }

    llama_batch_ext* batch = llama_batch_ext_init(handle->ctx);
    if (!batch) {
        LOGE("llama_batch_ext_init failed");
        return env->NewStringUTF("");
    }

    // Prefill prompt in chunks of handle->n_batch
    for (int pos = 0; pos < n_tok; pos += handle->n_batch) {
        int chunk = std::min(handle->n_batch, n_tok - pos);
        llama_batch_ext_clear(batch);
        for (int i = 0; i < chunk; ++i) {
            int32_t idx = llama_batch_ext_add_token(batch, 0, tokens[static_cast<size_t>(pos + i)]);
            if (idx < 0) {
                LOGE("llama_batch_ext_add_token failed at pos=%d (err=%d)", pos + i, idx);
                llama_batch_ext_free(batch);
                return env->NewStringUTF("");
            }
            llama_pos tok_pos = static_cast<llama_pos>(pos + i);
            llama_batch_ext_set_pos(batch, idx, &tok_pos);
            if (pos + i == n_tok - 1) {
                llama_batch_ext_set_output_logits(batch, idx, true);
            }
        }
        if (llama_process(handle->ctx, LLAMA_PROCESS_TYPE_DECODE, batch) != 0) {
            LOGE("llama_process failed during prefill at pos=%d", pos);
            llama_batch_ext_free(batch);
            return env->NewStringUTF("");
        }
    }

    // Official Qwen3-0.6B Instruct (non-thinking) sampler chain
    auto sparams = llama_sampler_chain_default_params();
    llama_sampler* smpl = llama_sampler_chain_init(sparams);
    int32_t n_vocab = llama_vocab_n_tokens(handle->vocab);
    int safe_top_k = std::max(1, std::min(100, static_cast<int>(topK > 0 ? topK : 20)));
    float safe_top_p = std::max(0.05f, std::min(1.0f, static_cast<float>(topP > 0.0f ? topP : 0.8f)));
    float safe_temp = std::max(0.05f, std::min(1.5f, static_cast<float>(temperature > 0.0f ? temperature : 0.7f)));
    float safe_pres = std::max(0.0f, std::min(2.0f, static_cast<float>(presencePenalty >= 0.0f ? presencePenalty : 1.5f)));

    llama_sampler_chain_add(smpl, llama_sampler_init_top_k(safe_top_k));
    llama_sampler_chain_add(smpl, llama_sampler_init_top_p(safe_top_p, 1));
    llama_sampler_chain_add(smpl, llama_sampler_init_penalties(n_vocab, 64, 1.0f, 0.0f, safe_pres));
    llama_sampler_chain_add(smpl, llama_sampler_init_temp(safe_temp));
    llama_sampler_chain_add(smpl, llama_sampler_init_dist(LLAMA_DEFAULT_SEED));

    std::string out_text;
    out_text.reserve(1024);
    int cur_pos = n_tok;

    for (int step = 0; step < gen_budget; ++step) {
        llama_token next_tok = llama_sampler_sample(smpl, handle->ctx, -1);
        llama_sampler_accept(smpl, next_tok);

        if (llama_vocab_is_eog(handle->vocab, next_tok)) {
            break;
        }

        char buf[256];
        int n_chars = llama_token_to_piece(handle->vocab, next_tok, buf, sizeof(buf), 0, true);
        if (n_chars > 0) {
            out_text.append(buf, static_cast<size_t>(n_chars));
            if (ends_with(out_text, "<|im_end|>") || ends_with(out_text, "<|endoftext|>")) {
                if (ends_with(out_text, "<|im_end|>")) out_text.resize(out_text.size() - 10);
                else out_text.resize(out_text.size() - 13);
                break;
            }
        }

        llama_batch_ext_clear(batch);
        int32_t idx = llama_batch_ext_add_token(batch, 0, next_tok);
        if (idx < 0) break;
        llama_pos tok_pos = static_cast<llama_pos>(cur_pos++);
        llama_batch_ext_set_pos(batch, idx, &tok_pos);
        llama_batch_ext_set_output_logits(batch, idx, true);
        if (llama_process(handle->ctx, LLAMA_PROCESS_TYPE_DECODE, batch) != 0) {
            LOGE("llama_process failed during decode step=%d", step);
            break;
        }
    }

    llama_sampler_free(smpl);
    llama_batch_ext_free(batch);
    return env->NewStringUTF(out_text.c_str());
#else
    (void)env; (void)ctxPtr; (void)jPrompt; (void)maxTokens;
    (void)temperature; (void)topP; (void)topK; (void)presencePenalty;
    return env->NewStringUTF("");
#endif
}

JNIEXPORT void JNICALL
Java_com_leafpulse_obd_LocalLlmPlugin_nativeUnload(
        JNIEnv*, jclass, jlong ctxPtr) {
    std::lock_guard<std::mutex> lock(g_llama_mutex);
#ifdef LEAFPULSE_HAS_LLAMA
    if (ctxPtr != 0) {
        auto* handle = reinterpret_cast<LeafLlamaHandle*>(ctxPtr);
        if (handle->ctx) llama_free(handle->ctx);
        if (handle->model) llama_model_free(handle->model);
        delete handle;
        llama_backend_free();
        LOGI("Unloaded GGUF model cleanly");
    }
#else
    (void)ctxPtr;
#endif
}

}
