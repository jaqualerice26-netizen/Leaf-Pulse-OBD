cmake_minimum_required(VERSION 3.22.1)
project(leafpulse_llama LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# If ggml-org/llama.cpp is vendored under third_party/llama.cpp, link it with GGML_OPENMP=OFF
if(EXISTS "${CMAKE_CURRENT_SOURCE_DIR}/third_party/llama.cpp/CMakeLists.txt")
    set(GGML_OPENMP OFF CACHE BOOL "" FORCE)
    set(LLAMA_BUILD_TESTS OFF CACHE BOOL "" FORCE)
    set(LLAMA_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
    add_subdirectory(third_party/llama.cpp llama_build)
    add_library(leafpulse_llama SHARED leafpulse_llama_jni.cpp)
    target_compile_definitions(leafpulse_llama PRIVATE LEAFPULSE_HAS_LLAMA=1)
    target_link_libraries(leafpulse_llama llama log android)
else()
    add_library(leafpulse_llama SHARED leafpulse_llama_jni.cpp)
    target_link_libraries(leafpulse_llama log android)
endif()
