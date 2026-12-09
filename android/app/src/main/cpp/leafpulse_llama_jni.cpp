#include <jni.h>
#include <string>

#ifdef LEAFPULSE_HAS_LLAMA
#include "llama.h"
#endif

extern "C" {

JNIEXPORT jlong JNICALL
Java_com_leafpulse_obd_LocalLlmPlugin_nativeLoadModel(
        JNIEnv* env, jclass, jstring jPath, jint nCtx, jint nThreads) {
#ifdef LEAFPULSE_HAS_LLAMA
    const char* path = env->GetStringUTFChars(jPath, nullptr);
    llama_backend_init();
    llama_model_params mparams = llama_model_default_params();
    mparams.use_mmap = true;
    llama_model* model = llama_model_load_from_file(path, mparams);
    env->ReleaseStringUTFChars(jPath, path);
    if (!model) return 0;
    llama_context_params cparams = llama_context_default_params();
    cparams.n_ctx = static_cast<uint32_t>(nCtx);
    cparams.n_threads = nThreads;
    llama_context* ctx = llama_init_from_model(model, cparams);
    if (!ctx) {
        llama_model_free(model);
        return 0;
    }
    return reinterpret_cast<jlong>(ctx);
#else
    (void)env; (void)jPath; (void)nCtx; (void)nThreads;
    return 0;
#endif
}

JNIEXPORT jstring JNICALL
Java_com_leafpulse_obd_LocalLlmPlugin_nativeInfer(
        JNIEnv* env, jclass, jlong ctxPtr, jstring jPrompt, jint maxTokens) {
    (void)ctxPtr; (void)jPrompt; (void)maxTokens;
    return env->NewStringUTF("");
}

JNIEXPORT void JNICALL
Java_com_leafpulse_obd_LocalLlmPlugin_nativeUnload(
        JNIEnv*, jclass, jlong ctxPtr) {
#ifdef LEAFPULSE_HAS_LLAMA
    if (ctxPtr != 0) {
        auto* ctx = reinterpret_cast<llama_context*>(ctxPtr);
        const llama_model* model = llama_get_model(ctx);
        llama_free(ctx);
        if (model) llama_model_free(const_cast<llama_model*>(model));
        llama_backend_free();
    }
#else
    (void)ctxPtr;
#endif
}

}
