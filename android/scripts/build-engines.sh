#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
ENGINE_COMMIT=f3e6969d11d1bec17eba26e7ae0e629ad4af71dd
ENGINE_WORK="${RUNNER_TEMP:-/tmp}/yijian-fairy"
mkdir -p "$ENGINE_WORK"
curl --fail --location --retry 3 "https://codeload.github.com/fairy-stockfish/Fairy-Stockfish/tar.gz/$ENGINE_COMMIT" -o "$ENGINE_WORK/source.tar.gz"
tar -xzf "$ENGINE_WORK/source.tar.gz" -C "$ENGINE_WORK"
SOURCE="$ENGINE_WORK/Fairy-Stockfish-$ENGINE_COMMIT/src"
# This pinned upstream predates LLVM 18; the new pass manager is now the default.
sed -i 's/-fexperimental-new-pass-manager//g' "$SOURCE/Makefile"
NDK_BIN="$ANDROID_HOME/ndk/27.2.12479018/toolchains/llvm/prebuilt/linux-x86_64/bin"
for target in 'arm64-v8a:armv8:aarch64-linux-android26-clang++' 'armeabi-v7a:armv7-neon:armv7a-linux-androideabi26-clang++' 'x86_64:x86-64:x86_64-linux-android26-clang++'; do
 IFS=: read -r abi arch compiler <<< "$target"
 mkdir -p "$ROOT/android/app/src/main/jniLibs/$abi"
 make -C "$SOURCE" clean
 make -C "$SOURCE" -j2 build ARCH="$arch" COMP=ndk CXX="$NDK_BIN/$compiler" largeboards=yes nnue=no EXE=libfairy.so EXTRALDFLAGS='-Wl,-z,max-page-size=16384' 2>&1 | tail -30
 "$NDK_BIN/llvm-strip" "$SOURCE/libfairy.so"
 cp "$SOURCE/libfairy.so" "$ROOT/android/app/src/main/jniLibs/$abi/libfairy.so"
done
mkdir -p "$ROOT/android/app/src/main/assets/licenses"
cp "$ENGINE_WORK/Fairy-Stockfish-$ENGINE_COMMIT/Copying.txt" "$ROOT/android/app/src/main/assets/licenses/Fairy-Stockfish-GPL.txt"
cp "$ENGINE_WORK/Fairy-Stockfish-$ENGINE_COMMIT/AUTHORS" "$ROOT/android/app/src/main/assets/licenses/Fairy-Stockfish-AUTHORS.txt"
# The matching source and local compilation flags accompany the APK release.
cp "$ENGINE_WORK/source.tar.gz" "$ROOT/android/fairy-stockfish-source.tar.gz"
