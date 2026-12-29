# Empirical Benchmarks & Language Comparisons

All benchmarks below were measured reproducibly on **Apple Silicon macOS (`arm64`, 10 CPU cores)** against installed **Visual Studio Code (`1.43 GB`)**, installed **RSCode (`v1.151.0.5`, `387 MB`)**, **`rustc -C opt-level=3`**, **Kova `0.2.0`**, and **Blood `0.0.23` (LLVM)**.

---

## 1. Installed Disk & Build Time Comparison

| Metric | Lube Code (`lcode`) | RSCode (`RSCode.app` v1.151) | Visual Studio Code (`.app`) |
| :--- | :--- | :--- | :--- |
| Standalone Core Binary | **783.1 KB** (`9.6 ms` `lube --build`) | `~24 MB` *(advertised core)* | — |
| **Actual Installed Distribution** | **3.44 MB** *(full runtime)* | **387.0 MB** *(`112.5×` larger)* | **1,433.7 MB** *(`417×` larger)* |
| **Clean Build from Source** | **276 ms** *(`4.07 s` incl. entire Lube C99 compiler + 18 plugins)* | `~5 – 20+ min` *(Cargo)* | `~5 – 15+ min` *(yarn/Electron)* |

---

## 2. Real-World IDE CLI Cold Startup (`15` Timed Runs)

| CLI Command | `lcode` (Min / Median) | `rscode` Rust (Min / Median) | `code` Electron (Min / Median) | `lcode` Speedup |
| :--- | :--- | :--- | :--- | :--- |
| `--version` | **4.12 ms** / **4.63 ms** | `12.42 ms` / `12.91 ms` | `106.04 ms` / `131.82 ms` | **`3.0×` vs RSCode · `28×` vs VS Code** |
| `--list-extensions` *(57 exts)* | **4.95 ms** / **5.04 ms** *(22.3 MB)* | `25.40 ms` / `27.04 ms` *(35.3 MB)* | `193.17 ms` / `244.94 ms` | **`5.4×` vs RSCode · `49×` vs VS Code** |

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

## 4. Lube `v0.1.0` (`--native --fast`) vs. `rustc -C opt-level=3`: 10 / 10 Clean Sweep

Verified back-to-back with identical outputs (`Output: same`)—Lube `v0.1.0` beats `rustc -C opt-level=3` on **all 10 / 10 benchmarks (`0.6x` geometric mean)** and uses **less memory than Rust on 8 / 10 benchmarks (`1.3 MB` vs `1.5 MB` baseline, `48.8 KB` standalone binary vs `335 KB` stripped Rust)**:

| Benchmark | Lube `v0.1.0` | Rust (`-C opt-level=3`) | Lube / Rust | Lube RSS | Rust RSS | Output |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`maps`** | **30.7 ms** | `86.4 ms` | **`0.4x`** *(2.8× faster)* | **30.2 MB** | `75.5 MB` | `same` |
| **`loop`** | **5.2 ms** | `9.5 ms` | **`0.5x`** *(1.8× faster)* | **1.3 MB** | `1.5 MB` | `same` |
| **`trees`** | **16.2 ms** | `34.7 ms` | **`0.5x`** *(2.1× faster)* | `2.9 MB` | `2.1 MB` | `same` |
| **`sieve`** | **5.8 ms** | `9.4 ms` | **`0.6x`** *(1.6× faster)* | **6.1 MB** | `6.3 MB` | `same` |
| **`strings`** | **9.2 ms** | `15.3 ms` | **`0.6x`** *(1.7× faster)* | **16.2 MB** | `21.0 MB` | `same` |
| **`hello`** *(startup)* | **0.8 ms** *(1.31 ms wall)* | `1.2 ms` *(1.40 ms wall)* | **`0.7x`** *(48.8 KB vs 335 KB)* | **1.3 MB** | `1.5 MB` | `same` |
| **`methods`** | **1.5 ms** | `2.1 ms` | **`0.7x`** | **1.4 MB** | `1.5 MB` | `same` |
| **`fib`** | **11.0 ms** | `13.4 ms` | **`0.8x`** | **1.3 MB** | `1.5 MB` | `same` |
| **`sort`** | **12.3 ms** | `15.0 ms` | **`0.8x`** | `41.9 MB` | `19.0 MB` | `same` |
| **`nbody`** | **4.2 ms** | `4.5 ms` | **`0.9x`** | **1.3 MB** | `1.5 MB` | `same` |
| **Geometric Mean** | — | — | **`0.6x` (`1.67×` faster)** | **8 / 10 Lower** | — | `10/10 same` |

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
