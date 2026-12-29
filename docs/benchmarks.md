# Empirical Benchmarks & Language Comparisons

All benchmarks below were measured reproducibly on **Apple Silicon macOS (`arm64`, 10 CPU cores)** against installed **Visual Studio Code (`1.43 GB`)**, installed **RSCode (`v1.151.0.5`, `387 MB`)**, **`rustc -C opt-level=3`**, **Kova `0.2.0`**, and **Blood `0.0.23` (LLVM)**.

---

## 1. Installed Disk & Build Time Comparison

| Metric | Lube Code (`lcode`) | RSCode (`RSCode.app` v1.151) | Visual Studio Code (`.app`) |
| :--- | :--- | :--- | :--- |
| Standalone Core Binary | **939.0 KB** (`32 KB` Mach-O `__DATA` BSS) | `~24 MB` *(advertised core)* | — |
| **Core Runtime (`bin + plugins + ui + ext_host`)** | **1.92 MB** *(tree-shaken 4 C99 plugins)* | — | — |
| **Signed Installed `.app` Distribution** | **2.54 MB** *(`2,604 KB` signed `.app`)* | **387.0 MB** *(`152×` larger)* | **1,433.7 MB** *(`564×` larger)* |
| **Clean Build from Source** | **276 ms** *(`4.07 s` incl. entire Lube C99 compiler + 18 plugins)* | `~5 – 20+ min` *(Cargo)* | `~5 – 15+ min` *(yarn/Electron)* |

---

## 2. Real-World Desktop Suite CLI Cold Startup (`15` Timed Runs on Apple M5)

| CLI Command | Lube `0.1.1` Native App (Min / Median) | `rscode` Rust (Min / Median) | `code` Electron (Min / Median) | Speedup & Footprint |
| :--- | :--- | :--- | :--- | :--- |
| `lcode --version` | **4.21 ms** / **5.28 ms** *(20.8 MB)* | `12.42 ms` / `12.91 ms` | `106.04 ms` / `131.82 ms` | **`3.0×` vs RSCode · `25×+` vs VS Code** |
| `lcode --list-extensions` *(57 exts)* | **4.90 ms** / **5.00 ms** *(22.4 MB)* | `25.40 ms` / `27.04 ms` *(35.3 MB)* | `193.17 ms` / `244.94 ms` | **`5.2×` vs RSCode (`-37%` RAM) · `49×` vs VS Code** |
| `ltext --version` *(Lube Text)* | **3.69 ms** / **3.83 ms** *(19.3 MB)* | — | — | **`3.19 MB` signed `.app` (`519 KB` bin)** |
| `lgit --version` *(Lube Git)* | **3.70 ms** / **3.88 ms** *(19.8 MB)* | — | `~350+ ms` *(GH Desktop)* | **`2.93 MB` signed `.app` (`386×` < Electron)** |
| `loffice --version` *(Lube Office)* | **4.28 ms** / **4.37 ms** *(20.8 MB)* | — | — | **`3.34 MB` signed `.app` (`829 KB` bin)** |
| `lpost --version` *(Lube Post)* | **5.60 ms** / **6.01 ms** *(21.9 MB)* | — | `~400+ ms` *(Postman)* | **`3.06 MB` signed `.app` (`152×` < Postman)** |

---

## 3. Full Process-Tree Memory Footprint (RSS, 57 Extensions)

Because `src/ext_host_bridge.lube` boots **100% Node-free** (`0 MB` Node.js RSS during startup and core coding/editing, lazily spawning `--max-old-space-size=256` Node only when an imperative JS plugin view is invoked), `bench/run_benchmark.py` (`bench/latest_results.json`) measures **176.56 MB total RSS** across all processes:

| Process in `lcode` Tree | RSS Memory | Role |
| :--- | :--- | :--- |
| `lcode` | **91.67 MB** | Lube `v0.1.0` VM + `lcode_os.dylib` native Cocoa, HTTP/WS & POSIX PTY core |
| `com.apple.WebKit.WebContent` | **43.52 MB** | Workbench DOM, virtualized multi-cursor editor & Retina minimap |
| `com.apple.WebKit.GPU` | **28.25 MB** | macOS Metal window & canvas compositing |
| `com.apple.WebKit.Networking` | **13.12 MB** | Localhost HTTP/WebSocket & Marketplace transport |
| **Total `lcode` Tree (Node-Free Boot, 57 Exts Indexed)** | **176.56 MB** | **vs `2,295.31 MB` across 60 processes in Electron VS Code (`13.0×` less RAM)** |
| *(Optional) On-Demand `node ext_host/host.js`* | *`+44.00 MB`* | *Spawned lazily only when activating imperative `.js` extension views (`~257.6 MB` total)* |

---

## 4. Lube `v0.1.1` (`--native --fast`) vs. `rustc -C opt-level=3` & Cargo `lto = "fat"`

Rebuilt with Lube `v0.1.1`'s compact `64 B ObjMap` + `16 B/field` class layout (`-59.3%` OOP RAM), demand-paged `Interp` VM stacks (`16–32 KB` Mach-O `__DATA` BSS vs `33.6 MB`), whole-program C99 `restrict` (`noalias`) + `LubeNInt` `int64_t` arenas, and hoisted IEEE-754 sticky-exception checks, Lube **wins 4 of 5 multi-subsystem large-application benchmarks against `rustc -O3 -C target-cpu=native` and Cargo `lto = "fat"`** (producing smaller binaries on **5 of 5**: `338–454 KB` vs `368–535 KB`, running `2.15×` faster than Cargo Fat-LTO across 6 packages and `2.25×` faster than Safe Rust `Arc<RwLock>` across 8 cores), while achieving a **`0.7x` geometric mean (`1.43×` faster)** across `bench/vs_rust` with **lower Peak RSS on 8 / 10 benchmarks**:

| Benchmark | Lube `v0.1.1` | Rust (`-C opt-level=3`) | Lube / Rust | Lube RSS | Rust RSS | Output |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`maps`** | **26.3 ms** | `85.7 ms` | **`0.3x`** *(3.26× faster)* | **30.2 MB** | `75.5 MB` | `same` |
| **`trees`** | **16.1 ms** | `33.6 ms` | **`0.5x`** *(2.09× faster)* | `2.9 MB` | `2.1 MB` | `same` |
| **`strings`** | **9.1 ms** | `15.1 ms` | **`0.6x`** *(1.66× faster)* | **16.2 MB** | `21.0 MB` | `same` |
| **`loop`** | **6.5 ms** | `9.5 ms` | **`0.7x`** *(1.46× faster)* | **1.4 MB** | `1.5 MB` | `same` |
| **`fib`** | **11.1 ms** | `13.2 ms` | **`0.8x`** | **1.4 MB** | `1.5 MB` | `same` |
| **`sieve`** | **7.1 ms** | `9.2 ms` | **`0.8x`** | **6.2 MB** | `6.3 MB` | `same` |
| **`sort`** | **11.7 ms** | `14.6 ms` | **`0.8x`** | **34.3 MB** | `19.0 MB` | `same` |
| **`methods`** | **1.9 ms** | `2.2 ms` | **`0.9x`** | **1.4 MB** | `1.5 MB` | `same` |
| **`hello`** *(startup)* | **1.2 ms** | `1.2 ms` | **`1.0x`** *(48.8 KB vs 335 KB)* | **1.4 MB** | `1.5 MB` | `same` |
| **`nbody`** | `5.7 ms` | `4.7 ms` | `1.2x` *(56.1M vs 71.4M instrs)* | **1.4 MB** | `1.5 MB` | `same` |
| **Geometric Mean** | — | — | **`0.7x` (`1.43×` faster)** | **8 / 10 Lower** | — | `10/10 same` |

---

## 5. Lube `v0.1.0` vs. Kova `0.2.0` & Blood `0.0.23` (LLVM): 8 / 8 Sweep + Live HMR

Across the 9-workload `lube-vs-blood-kova` suite on Apple Silicon (`10` cores), Lube `v0.1.0` beats **Kova `0.2.0` (`--release`) on 8 / 8 calculation benchmarks (`10.35 ms` vs `16.13 ms` geo mean = `1.56×` faster)** and beats **Blood `0.0.23` (`--release` LLVM, `14.35 ms`)**, while offering **2.1 ms** cold dev builds (`2.5 MB` compiler RSS) and built-in stateful **`lube --hot` HMR** (which neither Kova nor Blood has):

| Metric | Lube `v0.1.0` | Kova `0.2.0` | Blood `0.0.23` (LLVM) |
| :--- | :--- | :--- | :--- |
| **8-Workload Runtime Geo. Mean** | **10.35 ms** (`--fast`) / **10.78 ms** (`--native` checked) | `16.13 ms` (`--release`) | `14.35 ms` (`--release` LLVM) |
| **Cold Dev Compile** | **2.1 – 2.4 ms** *(2.5 MB RSS)* | `4.9 – 7.8 ms` *(16.0 MB RSS)* | `448 – 540 ms` *(290 MB RSS)* |
| **Pure Native Binary Size** | **48.8 – 49.4 KB** | `149.5 KB` | `133 – 214 KB` |
| **1st Cold Script / Startup** | **2.52 ms** (`1.69 ms` warm) | `372.8 ms` (`2.07 ms` warm) | `367.6 ms` (`2.09 ms` warm) |
| **Stateful Built-in HMR** | **Yes (`lube --hot` < 50 ms)** | No | No |
