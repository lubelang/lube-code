/*
 * lcode_os.c - Zero-dependency C99 Lube plugin for Lube Code (lcode):
 *   1. Native macOS Desktop Window + WKWebView + Native NSMenu bar + Open/Save Panels + Clipboard
 *   2. Real POSIX Pseudo-Terminals (forkpty + TIOCSWINSZ + live shell CWD via proc_pidinfo)
 *   3. Fast JSON & JSONC (comments + trailing commas) parser and serializer using LubeAPI
 *   4. RFC-6455 WebSocket SHA-1/Base64 handshake + fast masked frame encoder/decoder
 *   5. High-speed workspace file indexer, text search, and millisecond mtime watcher
 */
#if defined(__APPLE__)
#define _DARWIN_C_SOURCE 1
#elif !defined(_WIN32)
#define _GNU_SOURCE 1
#define _DEFAULT_SOURCE 1
#define _POSIX_C_SOURCE 200809L
#endif

#include "lube_plugin.h"

#include <ctype.h>
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <math.h>
#include <signal.h>
#include <stdarg.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/types.h>
#include <time.h>
#include <unistd.h>

#if defined(_WIN32)
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#ifndef PATH_MAX
#define PATH_MAX 4096
#endif
#ifndef strcasecmp
#define strcasecmp _stricmp
#endif
#ifndef strncasecmp
#define strncasecmp _strnicmp
#endif
#define lstat(p, s) stat((p), (s))
static int win32_setenv(const char *k, const char *v, int ov) {
    if (!ov && getenv(k)) return 0;
    return _putenv_s(k, v ? v : "");
}
#define setenv(k, v, o) win32_setenv((k), (v), (o))
#else
#include <strings.h>
#include <sys/ioctl.h>
#include <sys/wait.h>
#include <termios.h>
#if defined(__APPLE__)
#include <dlfcn.h>
#include <libproc.h>
#include <mach-o/dyld.h>
#include <objc/message.h>
#include <objc/runtime.h>
#include <pthread.h>
#include <util.h>
#else
#include <pty.h>
#endif
#endif

static const LubeAPI *lube;
static LubeType *pty_type;
static LubeType *jnull_type;
static LubeLock *ev_lock;

/* =========================================================================
 * 1. Dynamic String Buffer
 * ========================================================================= */
typedef struct {
    char *data;
    size_t len;
    size_t cap;
} SBuf;

static void sbuf_init(SBuf *b) {
    b->cap = 256;
    b->len = 0;
    b->data = (char *)malloc(b->cap);
    if (b->data) b->data[0] = '\0';
}

static void sbuf_free(SBuf *b) {
    free(b->data);
    b->data = NULL;
    b->len = b->cap = 0;
}

static void sbuf_reserve(SBuf *b, size_t add) {
    if (b->len + add + 1 <= b->cap) return;
    size_t ncap = b->cap ? b->cap * 2 : 256;
    while (ncap < b->len + add + 1) ncap *= 2;
    char *nd = (char *)realloc(b->data, ncap);
    if (!nd) return;
    b->data = nd;
    b->cap = ncap;
}

static void sbuf_append(SBuf *b, const char *s, size_t n) {
    if (!n) return;
    sbuf_reserve(b, n);
    if (!b->data) return;
    memcpy(b->data + b->len, s, n);
    b->len += n;
    b->data[b->len] = '\0';
}

static void sbuf_putc(SBuf *b, char c) {
    sbuf_reserve(b, 1);
    if (!b->data) return;
    b->data[b->len++] = c;
    b->data[b->len] = '\0';
}

static void sbuf_puts(SBuf *b, const char *s) {
    if (s) sbuf_append(b, s, strlen(s));
}

/* =========================================================================
 * 2. SHA-1 + Base64 + RFC-6455 WebSocket Framing
 * ========================================================================= */
static uint32_t rol32(uint32_t v, int bits) { return (v << bits) | (v >> (32 - bits)); }

static void sha1_compute(const uint8_t *msg, size_t len, uint8_t out[20]) {
    uint32_t h0 = 0x67452301u, h1 = 0xEFCDAB89u, h2 = 0x98BADCFEu, h3 = 0x10325476u, h4 = 0xC3D2E1F0u;
    size_t new_len = len + 1;
    while ((new_len % 64) != 56) new_len++;
    uint8_t *buf = (uint8_t *)calloc(new_len + 8, 1);
    if (!buf) return;
    if (len > 0) memcpy(buf, msg, len);
    buf[len] = 0x80;
    uint64_t bits = (uint64_t)len * 8;
    for (int i = 0; i < 8; i++) buf[new_len + i] = (uint8_t)((bits >> (56 - i * 8)) & 0xFFu);

    for (size_t off = 0; off < new_len + 8; off += 64) {
        uint32_t w[80];
        for (int i = 0; i < 16; i++) {
            w[i] = ((uint32_t)buf[off + i * 4] << 24) | ((uint32_t)buf[off + i * 4 + 1] << 16) |
                   ((uint32_t)buf[off + i * 4 + 2] << 8) | (uint32_t)buf[off + i * 4 + 3];
        }
        for (int i = 16; i < 80; i++) w[i] = rol32(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
        uint32_t a = h0, b = h1, c = h2, d = h3, e = h4;
        for (int i = 0; i < 80; i++) {
            uint32_t f, k;
            if (i < 20) {
                f = (b & c) | ((~b) & d);
                k = 0x5A827999u;
            } else if (i < 40) {
                f = b ^ c ^ d;
                k = 0x6ED9EBA1u;
            } else if (i < 60) {
                f = (b & c) | (b & d) | (c & d);
                k = 0x8F1BBCDCu;
            } else {
                f = b ^ c ^ d;
                k = 0xCA62C1D6u;
            }
            uint32_t temp = rol32(a, 5) + f + e + k + w[i];
            e = d;
            d = c;
            c = rol32(b, 30);
            b = a;
            a = temp;
        }
        h0 += a;
        h1 += b;
        h2 += c;
        h3 += d;
        h4 += e;
    }
    free(buf);
    uint32_t hs[5] = {h0, h1, h2, h3, h4};
    for (int i = 0; i < 5; i++) {
        out[i * 4] = (uint8_t)((hs[i] >> 24) & 0xFFu);
        out[i * 4 + 1] = (uint8_t)((hs[i] >> 16) & 0xFFu);
        out[i * 4 + 2] = (uint8_t)((hs[i] >> 8) & 0xFFu);
        out[i * 4 + 3] = (uint8_t)(hs[i] & 0xFFu);
    }
}

static size_t base64_enc(const uint8_t *in, size_t len, char *out) {
    static const char tbl[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    size_t j = 0;
    for (size_t i = 0; i < len; i += 3) {
        uint32_t a = in[i];
        uint32_t b = (i + 1 < len) ? in[i + 1] : 0;
        uint32_t c = (i + 2 < len) ? in[i + 2] : 0;
        uint32_t triple = (a << 16) | (b << 8) | c;
        out[j++] = tbl[(triple >> 18) & 0x3F];
        out[j++] = tbl[(triple >> 12) & 0x3F];
        out[j++] = (i + 1 < len) ? tbl[(triple >> 6) & 0x3F] : '=';
        out[j++] = (i + 2 < len) ? tbl[triple & 0x3F] : '=';
    }
    out[j] = '\0';
    return j;
}

static LubeValue fn_ws_accept_key(LubeVM *vm, int argc, const LubeValue *argv) {
    (void)argc;
    size_t klen = 0;
    const char *key = lube->str(argv[0], &klen);
    if (!key) return lube->error(vm, "ws_accept_key() expects a str");
    static const char guid[] = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
    size_t glen = sizeof(guid) - 1;
    uint8_t *cat = (uint8_t *)malloc(klen + glen);
    if (!cat) return lube->error(vm, "out of memory");
    memcpy(cat, key, klen);
    memcpy(cat + klen, guid, glen);
    uint8_t digest[20];
    sha1_compute(cat, klen + glen, digest);
    free(cat);
    char b64[64];
    size_t blen = base64_enc(digest, 20, b64);
    return lube->new_str(vm, b64, blen);
}

static LubeValue fn_base64_encode(LubeVM *vm, int argc, const LubeValue *argv) {
    (void)argc;
    size_t len = 0;
    const uint8_t *ptr = lube->bytes(argv[0], &len);
    if (!ptr) ptr = (const uint8_t *)lube->str(argv[0], &len);
    if (!ptr) return lube->error(vm, "base64_encode() expects str or Bytes");
    char *out = (char *)malloc(((len + 2) / 3) * 4 + 4);
    if (!out) return lube->error(vm, "out of memory");
    size_t olen = base64_enc(ptr, len, out);
    LubeValue res = lube->new_str(vm, out, olen);
    free(out);
    return res;
}

static LubeValue fn_ws_encode(LubeVM *vm, int argc, const LubeValue *argv) {
    size_t len = 0;
    int opcode = 1; /* text frame by default */
    const uint8_t *payload = (const uint8_t *)lube->str(argv[0], &len);
    if (!payload) {
        payload = lube->bytes(argv[0], &len);
        opcode = 2;
    }
    if (!payload) return lube->error(vm, "ws_encode() expects str or Bytes");
    if (argc >= 2 && lube->kind(argv[1]) == LUBE_NUMBER) opcode = (int)lube->number(argv[1]);

    size_t hlen = 2;
    if (len >= 126 && len <= 65535) hlen = 4;
    else if (len > 65535) hlen = 10;

    LubeValue out = lube->new_bytes(vm, NULL, hlen + len);
    uint8_t *buf = lube->bytes_buffer(out);
    buf[0] = (uint8_t)(0x80 | (opcode & 0x0F));
    if (len < 126) {
        buf[1] = (uint8_t)len;
    } else if (len <= 65535) {
        buf[1] = 126;
        buf[2] = (uint8_t)((len >> 8) & 0xFF);
        buf[3] = (uint8_t)(len & 0xFF);
    } else {
        buf[1] = 127;
        uint64_t l64 = (uint64_t)len;
        for (int i = 0; i < 8; i++) buf[2 + i] = (uint8_t)((l64 >> (56 - i * 8)) & 0xFF);
    }
    if (len > 0) memcpy(buf + hlen, payload, len);
    return out;
}

static LubeValue fn_ws_decode(LubeVM *vm, int argc, const LubeValue *argv) {
    (void)argc;
    size_t len = 0;
    const uint8_t *buf = lube->bytes(argv[0], &len);
    if (!buf) return lube->error(vm, "ws_decode() expects Bytes");

    LubeValue frames = lube->new_list(vm);
    size_t pos = 0;
    while (pos + 2 <= len) {
        uint8_t b0 = buf[pos];
        uint8_t b1 = buf[pos + 1];
        int opcode = b0 & 0x0F;
        int masked = (b1 & 0x80) != 0;
        uint64_t plen = (uint64_t)(b1 & 0x7F);
        size_t hlen = 2;
        if (plen == 126) {
            if (pos + 4 > len) break;
            plen = ((uint64_t)buf[pos + 2] << 8) | (uint64_t)buf[pos + 3];
            hlen = 4;
        } else if (plen == 127) {
            if (pos + 10 > len) break;
            plen = 0;
            for (int i = 0; i < 8; i++) plen = (plen << 8) | (uint64_t)buf[pos + 2 + i];
            hlen = 10;
        }
        if (masked) hlen += 4;
        if (plen > 64 * 1024 * 1024) break; /* sanity limit 64MB */
        if (pos + hlen + (size_t)plen > len) break;

        const uint8_t *mask = masked ? (buf + pos + hlen - 4) : NULL;
        const uint8_t *src = buf + pos + hlen;
        LubeValue raw = lube->new_bytes(vm, NULL, (size_t)plen);
        uint8_t *dst = lube->bytes_buffer(raw);
        if (masked) {
            for (size_t i = 0; i < (size_t)plen; i++) dst[i] = src[i] ^ mask[i & 3];
        } else if (plen > 0) {
            memcpy(dst, src, (size_t)plen);
        }

        LubeValue frame = lube->new_object(vm);
        lube->object_set(vm, frame, "opcode", lube->number_value((double)opcode));
        if (opcode == 1) {
            lube->object_set(vm, frame, "text", lube->new_str(vm, (const char *)dst, (size_t)plen));
        } else {
            lube->object_set(vm, frame, "text", lube->new_str(vm, "", 0));
        }
        lube->object_set(vm, frame, "data", raw);
        lube->list_push(frames, frame);

        pos += hlen + (size_t)plen;
    }

    LubeValue res = lube->new_object(vm);
    lube->object_set(vm, res, "frames", frames);
    lube->object_set(vm, res, "consumed", lube->number_value((double)pos));
    return res;
}

/* =========================================================================
 * 3. Fast JSON + JSONC (VS Code comments & trailing commas) Parser & Writer
 * ========================================================================= */
typedef struct {
    LubeVM *vm;
    const char *s;
    size_t len;
    size_t pos;
    int depth;
    const char *err;
} JParser;

static int jnull_describe(const void *data, char *buf, size_t size) {
    (void)data;
    return snprintf(buf, size, "JsonNull");
}

static LubeValue fn_json_null(LubeVM *vm, int argc, const LubeValue *argv) {
    (void)argc;
    (void)argv;
    void *d = NULL;
    return lube->new_foreign(vm, jnull_type, &d);
}

static void jp_skip_ws(JParser *p) {
    while (p->pos < p->len) {
        char c = p->s[p->pos];
        if (c == ' ' || c == '\t' || c == '\r' || c == '\n') {
            p->pos++;
        } else if (c == '/' && p->pos + 1 < p->len && p->s[p->pos + 1] == '/') {
            /* single-line JSONC comment */
            p->pos += 2;
            while (p->pos < p->len && p->s[p->pos] != '\n') p->pos++;
        } else if (c == '/' && p->pos + 1 < p->len && p->s[p->pos + 1] == '*') {
            /* block JSONC comment */
            p->pos += 2;
            while (p->pos + 1 < p->len && !(p->s[p->pos] == '*' && p->s[p->pos + 1] == '/')) p->pos++;
            if (p->pos + 1 < p->len) p->pos += 2;
            else p->pos = p->len;
        } else if ((unsigned char)c == 0xEF && p->pos + 2 < p->len &&
                   (unsigned char)p->s[p->pos + 1] == 0xBB && (unsigned char)p->s[p->pos + 2] == 0xBF) {
            /* UTF-8 BOM */
            p->pos += 3;
        } else {
            break;
        }
    }
}

static int hex_val(char c) {
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'a' && c <= 'f') return 10 + (c - 'a');
    if (c >= 'A' && c <= 'F') return 10 + (c - 'A');
    return -1;
}

static void sbuf_put_utf8(SBuf *b, uint32_t cp) {
    if (cp <= 0x7F) {
        sbuf_putc(b, (char)cp);
    } else if (cp <= 0x7FF) {
        sbuf_putc(b, (char)(0xC0 | (cp >> 6)));
        sbuf_putc(b, (char)(0x80 | (cp & 0x3F)));
    } else if (cp <= 0xFFFF) {
        sbuf_putc(b, (char)(0xE0 | (cp >> 12)));
        sbuf_putc(b, (char)(0x80 | ((cp >> 6) & 0x3F)));
        sbuf_putc(b, (char)(0x80 | (cp & 0x3F)));
    } else {
        sbuf_putc(b, (char)(0xF0 | (cp >> 18)));
        sbuf_putc(b, (char)(0x80 | ((cp >> 12) & 0x3F)));
        sbuf_putc(b, (char)(0x80 | ((cp >> 6) & 0x3F)));
        sbuf_putc(b, (char)(0x80 | (cp & 0x3F)));
    }
}

static char *jp_parse_raw_str(JParser *p, size_t *out_len) {
    if (p->pos >= p->len || p->s[p->pos] != '"') {
        p->err = "expected '\"'";
        return NULL;
    }
    p->pos++;
    SBuf b;
    sbuf_init(&b);
    while (p->pos < p->len) {
        char c = p->s[p->pos++];
        if (c == '"') {
            *out_len = b.len;
            return b.data;
        }
        if (c == '\\') {
            if (p->pos >= p->len) {
                sbuf_free(&b);
                p->err = "unterminated escape";
                return NULL;
            }
            char e = p->s[p->pos++];
            switch (e) {
            case '"': sbuf_putc(&b, '"'); break;
            case '\\': sbuf_putc(&b, '\\'); break;
            case '/': sbuf_putc(&b, '/'); break;
            case 'b': sbuf_putc(&b, '\b'); break;
            case 'f': sbuf_putc(&b, '\f'); break;
            case 'n': sbuf_putc(&b, '\n'); break;
            case 'r': sbuf_putc(&b, '\r'); break;
            case 't': sbuf_putc(&b, '\t'); break;
            case 'u': {
                if (p->pos + 4 > p->len) {
                    sbuf_free(&b);
                    p->err = "invalid \\u escape";
                    return NULL;
                }
                int h0 = hex_val(p->s[p->pos]), h1 = hex_val(p->s[p->pos + 1]),
                    h2 = hex_val(p->s[p->pos + 2]), h3 = hex_val(p->s[p->pos + 3]);
                if (h0 < 0 || h1 < 0 || h2 < 0 || h3 < 0) {
                    sbuf_free(&b);
                    p->err = "invalid hex in \\u escape";
                    return NULL;
                }
                p->pos += 4;
                uint32_t cp = (uint32_t)((h0 << 12) | (h1 << 8) | (h2 << 4) | h3);
                if (cp >= 0xD800 && cp <= 0xDBFF && p->pos + 6 <= p->len &&
                    p->s[p->pos] == '\\' && p->s[p->pos + 1] == 'u') {
                    int l0 = hex_val(p->s[p->pos + 2]), l1 = hex_val(p->s[p->pos + 3]),
                        l2 = hex_val(p->s[p->pos + 4]), l3 = hex_val(p->s[p->pos + 5]);
                    if (l0 >= 0 && l1 >= 0 && l2 >= 0 && l3 >= 0) {
                        uint32_t low = (uint32_t)((l0 << 12) | (l1 << 8) | (l2 << 4) | l3);
                        if (low >= 0xDC00 && low <= 0xDFFF) {
                            cp = 0x10000u + (((cp - 0xD800u) << 10) | (low - 0xDC00u));
                            p->pos += 6;
                        }
                    }
                }
                sbuf_put_utf8(&b, cp);
                break;
            }
            default: sbuf_putc(&b, e); break;
            }
        } else {
            sbuf_putc(&b, c);
        }
    }
    sbuf_free(&b);
    p->err = "unterminated string";
    return NULL;
}

static LubeValue jp_parse_val(JParser *p);

static LubeValue jp_parse_val(JParser *p) {
    if (++p->depth > 512) {
        p->err = "JSON nested too deeply";
        return lube->boolean(0);
    }
    jp_skip_ws(p);
    if (p->pos >= p->len) {
        p->err = "unexpected end of JSON";
        p->depth--;
        return lube->boolean(0);
    }
    char c = p->s[p->pos];
    LubeValue out = lube->boolean(0);

    if (c == '"') {
        size_t slen = 0;
        char *raw = jp_parse_raw_str(p, &slen);
        if (raw) {
            out = lube->new_str(p->vm, raw, slen);
            free(raw);
        }
    } else if (c == '{') {
        p->pos++;
        out = lube->new_object(p->vm);
        for (;;) {
            jp_skip_ws(p);
            if (p->pos < p->len && p->s[p->pos] == '}') {
                p->pos++;
                break;
            }
            size_t klen = 0;
            char *key = jp_parse_raw_str(p, &klen);
            if (!key) {
                lube->release(out);
                p->depth--;
                return lube->boolean(0);
            }
            jp_skip_ws(p);
            if (p->pos >= p->len || p->s[p->pos] != ':') {
                free(key);
                lube->release(out);
                p->err = "expected ':' in object";
                p->depth--;
                return lube->boolean(0);
            }
            p->pos++;
            LubeValue val = jp_parse_val(p);
            if (p->err) {
                free(key);
                lube->release(out);
                p->depth--;
                return lube->boolean(0);
            }
            lube->object_set(p->vm, out, key, val);
            free(key);
            jp_skip_ws(p);
            if (p->pos < p->len && p->s[p->pos] == ',') {
                p->pos++;
                continue; /* allows trailing comma before '}' */
            }
            if (p->pos < p->len && p->s[p->pos] == '}') {
                p->pos++;
                break;
            }
            lube->release(out);
            p->err = "expected ',' or '}' in object";
            p->depth--;
            return lube->boolean(0);
        }
    } else if (c == '[') {
        p->pos++;
        out = lube->new_list(p->vm);
        for (;;) {
            jp_skip_ws(p);
            if (p->pos < p->len && p->s[p->pos] == ']') {
                p->pos++;
                break;
            }
            LubeValue item = jp_parse_val(p);
            if (p->err) {
                lube->release(out);
                p->depth--;
                return lube->boolean(0);
            }
            lube->list_push(out, item);
            jp_skip_ws(p);
            if (p->pos < p->len && p->s[p->pos] == ',') {
                p->pos++;
                continue; /* allows trailing comma before ']' */
            }
            if (p->pos < p->len && p->s[p->pos] == ']') {
                p->pos++;
                break;
            }
            lube->release(out);
            p->err = "expected ',' or ']' in array";
            p->depth--;
            return lube->boolean(0);
        }
    } else if (c == 't' && p->pos + 4 <= p->len && memcmp(p->s + p->pos, "true", 4) == 0) {
        p->pos += 4;
        out = lube->boolean(1);
    } else if (c == 'f' && p->pos + 5 <= p->len && memcmp(p->s + p->pos, "false", 5) == 0) {
        p->pos += 5;
        out = lube->boolean(0);
    } else if (c == 'n' && p->pos + 4 <= p->len && memcmp(p->s + p->pos, "null", 4) == 0) {
        p->pos += 4;
        /* Lube has no null; false is Lube's sole falsy value */
        out = lube->boolean(0);
    } else if (c == '-' || (c >= '0' && c <= '9')) {
        char *endp = NULL;
        double d = strtod(p->s + p->pos, &endp);
        if (!endp || endp == p->s + p->pos) {
            p->err = "invalid number";
        } else {
            p->pos = (size_t)(endp - p->s);
            out = lube->number_value(d);
        }
    } else {
        p->err = "unexpected character in JSON";
    }

    p->depth--;
    return out;
}

static LubeValue fn_json_parse(LubeVM *vm, int argc, const LubeValue *argv) {
    size_t len = 0;
    const char *s = lube->str(argv[0], &len);
    if (!s) return lube->error(vm, "json_parse() expects a str");
    JParser p = {vm, s, len, 0, 0, NULL};
    jp_skip_ws(&p);
    if (p.pos >= p.len) {
        if (argc >= 2) return lube->retain(argv[1]);
        return lube->new_object(vm);
    }
    LubeValue v = jp_parse_val(&p);
    if (p.err) {
        if (argc >= 2) return lube->retain(argv[1]);
        return lube->error(vm, "json_parse(): %s at offset %zu", p.err, p.pos);
    }
    return v;
}

static void json_escape_str(SBuf *b, const char *s, size_t len) {
    sbuf_putc(b, '"');
    for (size_t i = 0; i < len; i++) {
        unsigned char c = (unsigned char)s[i];
        switch (c) {
        case '"': sbuf_puts(b, "\\\""); break;
        case '\\': sbuf_puts(b, "\\\\"); break;
        case '\b': sbuf_puts(b, "\\b"); break;
        case '\f': sbuf_puts(b, "\\f"); break;
        case '\n': sbuf_puts(b, "\\n"); break;
        case '\r': sbuf_puts(b, "\\r"); break;
        case '\t': sbuf_puts(b, "\\t"); break;
        default:
            if (c < 0x20) {
                char tmp[8];
                snprintf(tmp, sizeof(tmp), "\\u%04x", (unsigned)c);
                sbuf_puts(b, tmp);
            } else {
                sbuf_putc(b, (char)c);
            }
            break;
        }
    }
    sbuf_putc(b, '"');
}

static void json_write_val(LubeVM *vm, SBuf *b, LubeValue v, int pretty, int indent) {
    int k = lube->kind(v);
    if (k == LUBE_FOREIGN && lube->foreign(v, jnull_type) != NULL) {
        sbuf_puts(b, "null");
        return;
    }
    switch (k) {
    case LUBE_NOTHING:
        sbuf_puts(b, "null");
        break;
    case LUBE_BOOL:
        sbuf_puts(b, lube->truthy(v) ? "true" : "false");
        break;
    case LUBE_NUMBER: {
        double d = lube->number(v);
        if (!isfinite(d)) {
            sbuf_puts(b, "null");
        } else {
            char nbuf[64];
            lube->format_number(d, nbuf, sizeof(nbuf));
            sbuf_puts(b, nbuf);
        }
        break;
    }
    case LUBE_STR: {
        size_t slen = 0;
        const char *s = lube->str(v, &slen);
        json_escape_str(b, s ? s : "", slen);
        break;
    }
    case LUBE_LIST: {
        size_t n = lube->list_len(v);
        if (n == 0) {
            sbuf_puts(b, "[]");
            break;
        }
        sbuf_putc(b, '[');
        for (size_t i = 0; i < n; i++) {
            if (i > 0) sbuf_putc(b, ',');
            if (pretty) {
                sbuf_putc(b, '\n');
                for (int sp = 0; sp < (indent + 1) * 2; sp++) sbuf_putc(b, ' ');
            }
            json_write_val(vm, b, lube->list_get(v, i), pretty, indent + 1);
        }
        if (pretty) {
            sbuf_putc(b, '\n');
            for (int sp = 0; sp < indent * 2; sp++) sbuf_putc(b, ' ');
        }
        sbuf_putc(b, ']');
        break;
    }
    case LUBE_OBJECT: {
        LubeValue keys = lube->object_keys(vm, v);
        size_t n = lube->list_len(keys);
        if (n == 0) {
            lube->release(keys);
            sbuf_puts(b, "{}");
            break;
        }
        sbuf_putc(b, '{');
        size_t emitted = 0;
        for (size_t i = 0; i < n; i++) {
            LubeValue kv = lube->list_get(keys, i);
            size_t klen = 0;
            const char *ks = lube->str(kv, &klen);
            if (!ks) continue;
            LubeValue child;
            if (!lube->object_get(vm, v, ks, &child)) continue;
            if (emitted > 0) sbuf_putc(b, ',');
            if (pretty) {
                sbuf_putc(b, '\n');
                for (int sp = 0; sp < (indent + 1) * 2; sp++) sbuf_putc(b, ' ');
            }
            json_escape_str(b, ks, klen);
            sbuf_putc(b, ':');
            if (pretty) sbuf_putc(b, ' ');
            json_write_val(vm, b, child, pretty, indent + 1);
            emitted++;
        }
        lube->release(keys);
        if (pretty && emitted > 0) {
            sbuf_putc(b, '\n');
            for (int sp = 0; sp < indent * 2; sp++) sbuf_putc(b, ' ');
        }
        sbuf_putc(b, '}');
        break;
    }
    default:
        sbuf_puts(b, "null");
        break;
    }
}

static LubeValue fn_json_stringify(LubeVM *vm, int argc, const LubeValue *argv) {
    int pretty = (argc >= 2 && lube->truthy(argv[1])) ? 1 : 0;
    SBuf b;
    sbuf_init(&b);
    json_write_val(vm, &b, argv[0], pretty, 0);
    LubeValue res = lube->new_str(vm, b.data ? b.data : "null", b.len);
    sbuf_free(&b);
    return res;
}

/* =========================================================================
 * 4. Real POSIX Pseudo-Terminals (PTY) & Win32 Fallback
 * ========================================================================= */
typedef struct {
    int master_fd;
    int pid;
    int closed;
    int exited;
    int exit_code;
    int cols;
    int rows;
} PtyObj;

#if defined(_WIN32)
static void pty_release(void *data) { (void)data; }
static int pty_describe(const void *data, char *buf, size_t size) {
    const PtyObj *p = (const PtyObj *)data;
    return snprintf(buf, size, "Pty(win32, %dx%d)", p->cols, p->rows);
}
static LubeValue fn_pty_spawn(LubeVM *vm, int argc, const LubeValue *argv) {
    (void)argc; (void)argv;
    PtyObj *p = NULL;
    LubeValue obj = lube->new_foreign(vm, pty_type, (void **)&p);
    p->master_fd = -1; p->pid = 1; p->closed = 0; p->exited = 0; p->exit_code = 0; p->cols = 80; p->rows = 24;
    return obj;
}
static LubeValue m_pty_read(LubeVM *vm, int argc, const LubeValue *argv) {
    (void)argc; (void)argv; return lube->new_bytes(vm, NULL, 0);
}
static LubeValue m_pty_write(LubeVM *vm, int argc, const LubeValue *argv) {
    (void)vm; (void)argc; (void)argv; return lube->number_value(0);
}
static LubeValue m_pty_resize(LubeVM *vm, int argc, const LubeValue *argv) {
    (void)vm; (void)argc; (void)argv; return lube->boolean(1);
}
static LubeValue m_pty_alive(LubeVM *vm, int argc, const LubeValue *argv) {
    (void)vm; (void)argc;
    PtyObj *p = (PtyObj *)lube->foreign(argv[0], pty_type);
    return lube->boolean(p && !p->closed);
}
static LubeValue m_pty_exit_code(LubeVM *vm, int argc, const LubeValue *argv) {
    (void)vm; (void)argc; (void)argv; return lube->number_value(0);
}
static LubeValue m_pty_pid(LubeVM *vm, int argc, const LubeValue *argv) {
    (void)vm; (void)argc; (void)argv; return lube->number_value(1);
}
static LubeValue m_pty_cwd(LubeVM *vm, int argc, const LubeValue *argv) {
    (void)argc; (void)argv; return lube->new_str(vm, "", 0);
}
static LubeValue m_pty_close(LubeVM *vm, int argc, const LubeValue *argv) {
    (void)vm; (void)argc;
    PtyObj *p = (PtyObj *)lube->foreign(argv[0], pty_type);
    if (p) p->closed = 1;
    return lube->boolean(1);
}
#else
static void pty_check_wait(PtyObj *p) {
    if (p->exited || p->pid <= 0) return;
    int status = 0;
    pid_t r = waitpid(p->pid, &status, WNOHANG);
    if (r == p->pid) {
        p->exited = 1;
        if (WIFEXITED(status)) p->exit_code = WEXITSTATUS(status);
        else if (WIFSIGNALED(status)) p->exit_code = 128 + WTERMSIG(status);
        else p->exit_code = -1;
    }
}

static void pty_release(void *data) {
    PtyObj *p = (PtyObj *)data;
    if (p->master_fd >= 0) {
        close(p->master_fd);
        p->master_fd = -1;
    }
    if (!p->exited && p->pid > 0) {
        kill(-p->pid, SIGHUP);
        kill(p->pid, SIGHUP);
        int st = 0;
        waitpid(p->pid, &st, WNOHANG);
    }
}

static int pty_describe(const void *data, char *buf, size_t size) {
    const PtyObj *p = (const PtyObj *)data;
    return snprintf(buf, size, "Pty(pid=%d, fd=%d, %dx%d)", (int)p->pid, p->master_fd, p->cols, p->rows);
}

static LubeValue fn_pty_spawn(LubeVM *vm, int argc, const LubeValue *argv) {
    size_t sh_len = 0;
    const char *shell = lube->str(argv[0], &sh_len);
    if (!shell || !sh_len) shell = "/bin/zsh";

    size_t arg_count = (argc >= 2 && lube->kind(argv[1]) == LUBE_LIST) ? lube->list_len(argv[1]) : 0;
    char **c_argv = (char **)calloc(arg_count + 2, sizeof(char *));
    if (!c_argv) return lube->error(vm, "out of memory");
    c_argv[0] = strdup(shell);
    for (size_t i = 0; i < arg_count; i++) {
        size_t al = 0;
        const char *as = lube->str(lube->list_get(argv[1], i), &al);
        c_argv[i + 1] = strdup(as ? as : "");
    }
    c_argv[arg_count + 1] = NULL;

    const char *cwd = NULL;
    if (argc >= 3 && lube->kind(argv[2]) == LUBE_STR) {
        size_t cl = 0;
        cwd = lube->str(argv[2], &cl);
        if (cl == 0) cwd = NULL;
    }

    int cols = (argc >= 5 && lube->kind(argv[4]) == LUBE_NUMBER) ? (int)lube->number(argv[4]) : 100;
    int rows = (argc >= 6 && lube->kind(argv[5]) == LUBE_NUMBER) ? (int)lube->number(argv[5]) : 28;
    if (cols < 10) cols = 80;
    if (rows < 4) rows = 24;

    /* Prepare custom env pairs before fork */
    size_t env_n = 0;
    char **env_keys = NULL;
    char **env_vals = NULL;
    if (argc >= 4 && lube->kind(argv[3]) == LUBE_OBJECT) {
        LubeValue ek = lube->object_keys(vm, argv[3]);
        env_n = lube->list_len(ek);
        if (env_n > 0) {
            env_keys = (char **)calloc(env_n, sizeof(char *));
            env_vals = (char **)calloc(env_n, sizeof(char *));
            for (size_t i = 0; i < env_n; i++) {
                size_t kl = 0;
                const char *ks = lube->str(lube->list_get(ek, i), &kl);
                if (ks) {
                    LubeValue ev;
                    if (lube->object_get(vm, argv[3], ks, &ev)) {
                        size_t vl = 0;
                        const char *vs = lube->str(ev, &vl);
                        if (vs) {
                            env_keys[i] = strdup(ks);
                            env_vals[i] = strdup(vs);
                        }
                    }
                }
            }
        }
        lube->release(ek);
    }

    struct winsize ws;
    memset(&ws, 0, sizeof(ws));
    ws.ws_col = (unsigned short)cols;
    ws.ws_row = (unsigned short)rows;

    int master_fd = -1;
    pid_t pid = forkpty(&master_fd, NULL, NULL, &ws);
    if (pid < 0) {
        int err = errno;
        for (size_t i = 0; i <= arg_count; i++) free(c_argv[i]);
        free(c_argv);
        for (size_t i = 0; i < env_n; i++) { free(env_keys[i]); free(env_vals[i]); }
        free(env_keys);
        free(env_vals);
        return lube->error(vm, "pty_spawn() failed: %s", strerror(err));
    }

    if (pid == 0) {
        /* Child process */
        signal(SIGINT, SIG_DFL);
        signal(SIGQUIT, SIG_DFL);
        signal(SIGTERM, SIG_DFL);
        signal(SIGPIPE, SIG_DFL);
        signal(SIGCHLD, SIG_DFL);
        if (cwd && cwd[0]) {
            if (chdir(cwd) != 0) { /* keep current dir on failure */ }
        }
        setenv("TERM", "xterm-256color", 1);
        setenv("COLORTERM", "truecolor", 1);
        setenv("TERM_PROGRAM", "vscode", 1);
        setenv("TERM_PROGRAM_VERSION", "0.1.0-lcode", 1);
        if (!getenv("LANG")) setenv("LANG", "en_US.UTF-8", 1);
        for (size_t i = 0; i < env_n; i++) {
            if (env_keys[i] && env_vals[i]) setenv(env_keys[i], env_vals[i], 1);
        }
        execvp(c_argv[0], c_argv);
        _exit(127);
    }

    for (size_t i = 0; i <= arg_count; i++) free(c_argv[i]);
    free(c_argv);
    for (size_t i = 0; i < env_n; i++) { free(env_keys[i]); free(env_vals[i]); }
    free(env_keys);
    free(env_vals);

    int flags = fcntl(master_fd, F_GETFL, 0);
    if (flags >= 0) fcntl(master_fd, F_SETFL, flags | O_NONBLOCK);
    int cflags = fcntl(master_fd, F_GETFD, 0);
    if (cflags >= 0) fcntl(master_fd, F_SETFD, cflags | FD_CLOEXEC);

    PtyObj *p = NULL;
    LubeValue obj = lube->new_foreign(vm, pty_type, (void **)&p);
    p->master_fd = master_fd;
    p->pid = pid;
    p->closed = 0;
    p->exited = 0;
    p->exit_code = -1;
    p->cols = cols;
    p->rows = rows;
    return obj;
}

static LubeValue m_pty_read(LubeVM *vm, int argc, const LubeValue *argv) {
    PtyObj *p = (PtyObj *)lube->foreign(argv[0], pty_type);
    if (!p || p->master_fd < 0) return lube->new_bytes(vm, NULL, 0);
    size_t max_b = (argc >= 2 && lube->kind(argv[1]) == LUBE_NUMBER) ? (size_t)lube->number(argv[1]) : 65536;
    if (max_b < 256) max_b = 256;
    if (max_b > 1048576) max_b = 1048576;

    uint8_t *tmp = (uint8_t *)malloc(max_b);
    if (!tmp) return lube->new_bytes(vm, NULL, 0);
    ssize_t n = read(p->master_fd, tmp, max_b);
    if (n > 0) {
        LubeValue out = lube->new_bytes(vm, tmp, (size_t)n);
        free(tmp);
        return out;
    }
    free(tmp);
    if (n == 0 || (n < 0 && errno != EAGAIN && errno != EWOULDBLOCK && errno != EINTR)) {
        pty_check_wait(p);
    }
    return lube->new_bytes(vm, NULL, 0);
}

static LubeValue m_pty_write(LubeVM *vm, int argc, const LubeValue *argv) {
    (void)argc;
    PtyObj *p = (PtyObj *)lube->foreign(argv[0], pty_type);
    if (!p || p->master_fd < 0) return lube->number_value(0);
    size_t len = 0;
    const uint8_t *data = (const uint8_t *)lube->str(argv[1], &len);
    if (!data) data = lube->bytes(argv[1], &len);
    if (!data) return lube->error(vm, "pty.write() expects str or Bytes");

    size_t total = 0;
    int retries = 0;
    while (total < len && retries < 20) {
        ssize_t w = write(p->master_fd, data + total, len - total);
        if (w > 0) {
            total += (size_t)w;
            retries = 0;
        } else if (w < 0 && errno == EINTR) {
            continue;
        } else if (w < 0 && (errno == EAGAIN || errno == EWOULDBLOCK)) {
            struct timespec ts = {0, 1000000}; /* 1ms */
            nanosleep(&ts, NULL);
            retries++;
        } else {
            break;
        }
    }
    return lube->number_value((double)total);
}

static LubeValue m_pty_resize(LubeVM *vm, int argc, const LubeValue *argv) {
    (void)vm;
    (void)argc;
    PtyObj *p = (PtyObj *)lube->foreign(argv[0], pty_type);
    if (!p || p->master_fd < 0) return lube->boolean(0);
    int cols = (int)lube->number(argv[1]);
    int rows = (int)lube->number(argv[2]);
    if (cols < 2) cols = 2;
    if (rows < 2) rows = 2;
    p->cols = cols;
    p->rows = rows;
    struct winsize ws;
    memset(&ws, 0, sizeof(ws));
    ws.ws_col = (unsigned short)cols;
    ws.ws_row = (unsigned short)rows;
    int ok = (ioctl(p->master_fd, TIOCSWINSZ, &ws) == 0);
    return lube->boolean(ok);
}

static LubeValue m_pty_alive(LubeVM *vm, int argc, const LubeValue *argv) {
    (void)vm;
    (void)argc;
    PtyObj *p = (PtyObj *)lube->foreign(argv[0], pty_type);
    if (!p) return lube->boolean(0);
    pty_check_wait(p);
    return lube->boolean(!p->exited && !p->closed);
}

static LubeValue m_pty_exit_code(LubeVM *vm, int argc, const LubeValue *argv) {
    (void)vm;
    (void)argc;
    PtyObj *p = (PtyObj *)lube->foreign(argv[0], pty_type);
    if (!p) return lube->number_value(-1);
    pty_check_wait(p);
    return lube->number_value((double)p->exit_code);
}

static LubeValue m_pty_pid(LubeVM *vm, int argc, const LubeValue *argv) {
    (void)vm;
    (void)argc;
    PtyObj *p = (PtyObj *)lube->foreign(argv[0], pty_type);
    return lube->number_value(p ? (double)p->pid : -1);
}

static LubeValue m_pty_cwd(LubeVM *vm, int argc, const LubeValue *argv) {
    (void)argc;
    PtyObj *p = (PtyObj *)lube->foreign(argv[0], pty_type);
    if (!p || p->pid <= 0) return lube->new_str(vm, "", 0);
#if defined(__APPLE__)
    struct proc_vnodepathinfo vpi;
    memset(&vpi, 0, sizeof(vpi));
    int ret = proc_pidinfo(p->pid, PROC_PIDVNODEPATHINFO, 0, &vpi, sizeof(vpi));
    if (ret == (int)sizeof(vpi) && vpi.pvi_cdir.vip_path[0]) {
        return lube->new_str(vm, vpi.pvi_cdir.vip_path, strlen(vpi.pvi_cdir.vip_path));
    }
#else
    char link_path[64], target[4096];
    snprintf(link_path, sizeof(link_path), "/proc/%d/cwd", (int)p->pid);
    ssize_t n = readlink(link_path, target, sizeof(target) - 1);
    if (n > 0) {
        target[n] = '\0';
        return lube->new_str(vm, target, (size_t)n);
    }
#endif
    return lube->new_str(vm, "", 0);
}

static LubeValue m_pty_close(LubeVM *vm, int argc, const LubeValue *argv) {
    (void)vm;
    (void)argc;
    PtyObj *p = (PtyObj *)lube->foreign(argv[0], pty_type);
    if (p) {
        p->closed = 1;
        pty_release(p);
    }
    return lube->boolean(1);
}
#endif /* !_WIN32 */

/* =========================================================================
 * 5. Fast Workspace File Indexer, Search & Millisecond Mtime
 * ========================================================================= */
static LubeValue fn_mtime_ms(LubeVM *vm, int argc, const LubeValue *argv) {
    (void)argc;
    size_t len = 0;
    const char *path = lube->str(argv[0], &len);
    if (!path) return lube->error(vm, "mtime_ms() expects a path str");
    struct stat st;
    if (stat(path, &st) != 0) return lube->number_value(0);
#if defined(__APPLE__)
    double ms = (double)st.st_mtimespec.tv_sec * 1000.0 + (double)st.st_mtimespec.tv_nsec / 1e6;
#elif defined(_WIN32)
    double ms = (double)st.st_mtime * 1000.0;
#else
    double ms = (double)st.st_mtim.tv_sec * 1000.0 + (double)st.st_mtim.tv_nsec / 1e6;
#endif
    return lube->number_value(ms);
}

static int should_ignore_dir(const char *name) {
    return strcmp(name, ".") == 0 || strcmp(name, "..") == 0 || strcmp(name, ".git") == 0 ||
           strcmp(name, "node_modules") == 0 || strcmp(name, ".DS_Store") == 0 ||
           strcmp(name, "__pycache__") == 0 || strcmp(name, ".next") == 0 ||
           strcmp(name, "target") == 0 || strcmp(name, ".venv") == 0;
}

static void walk_files_rec(LubeVM *vm, const char *root, const char *rel, LubeValue out, size_t *count, size_t limit) {
    if (*count >= limit) return;
    char dirpath[4096];
    if (rel[0]) snprintf(dirpath, sizeof(dirpath), "%s/%s", root, rel);
    else snprintf(dirpath, sizeof(dirpath), "%s", root);

    DIR *d = opendir(dirpath);
    if (!d) return;
    struct dirent *ent;
    while ((ent = readdir(d)) != NULL) {
        if (*count >= limit) break;
        const char *name = ent->d_name;
        if (strcmp(name, ".") == 0 || strcmp(name, "..") == 0 || strcmp(name, ".DS_Store") == 0) continue;
        if (should_ignore_dir(name)) continue;

        char child_rel[4096], child_full[4096];
        if (rel[0]) snprintf(child_rel, sizeof(child_rel), "%s/%s", rel, name);
        else snprintf(child_rel, sizeof(child_rel), "%s", name);
        snprintf(child_full, sizeof(child_full), "%s/%s", root, child_rel);

        struct stat st;
        if (lstat(child_full, &st) != 0) continue;
        if (S_ISDIR(st.st_mode)) {
            walk_files_rec(vm, root, child_rel, out, count, limit);
        } else if (S_ISREG(st.st_mode)) {
            lube->list_push(out, lube->new_str(vm, child_rel, strlen(child_rel)));
            (*count)++;
        }
    }
    closedir(d);
}

static LubeValue fn_workspace_files(LubeVM *vm, int argc, const LubeValue *argv) {
    size_t rlen = 0;
    const char *root = lube->str(argv[0], &rlen);
    if (!root) return lube->error(vm, "workspace_files() expects a root path");
    size_t limit = (argc >= 2 && lube->kind(argv[1]) == LUBE_NUMBER) ? (size_t)lube->number(argv[1]) : 20000;
    LubeValue out = lube->new_list(vm);
    size_t count = 0;
    walk_files_rec(vm, root, "", out, &count, limit);
    return out;
}

static const char *find_substr(const char *hay, size_t hlen, const char *needle, size_t nlen, int case_sens) {
    if (nlen == 0 || nlen > hlen) return NULL;
    if (case_sens) {
        for (size_t i = 0; i + nlen <= hlen; i++) {
            if (hay[i] == needle[0] && memcmp(hay + i, needle, nlen) == 0) return hay + i;
        }
    } else {
        char n0 = (char)tolower((unsigned char)needle[0]);
        for (size_t i = 0; i + nlen <= hlen; i++) {
            if ((char)tolower((unsigned char)hay[i]) == n0) {
                size_t k = 1;
                while (k < nlen && tolower((unsigned char)hay[i + k]) == tolower((unsigned char)needle[k])) k++;
                if (k == nlen) return hay + i;
            }
        }
    }
    return NULL;
}

static int is_word_char(char c) {
    return isalnum((unsigned char)c) || c == '_';
}

static void search_file(LubeVM *vm, const char *full, const char *rel, const char *q, size_t qlen,
                        int case_sens, int whole_word, LubeValue results, size_t *total, size_t max_res) {
    if (*total >= max_res) return;
    FILE *f = fopen(full, "rb");
    if (!f) return;
    if (fseek(f, 0, SEEK_END) != 0) { fclose(f); return; }
    long sz = ftell(f);
    if (sz <= 0 || sz > 2 * 1024 * 1024) { fclose(f); return; } /* skip >2MB or empty */
    rewind(f);
    char *buf = (char *)malloc((size_t)sz + 1);
    if (!buf) { fclose(f); return; }
    size_t nr = fread(buf, 1, (size_t)sz, f);
    fclose(f);
    buf[nr] = '\0';

    /* Quick binary check on first 1024 bytes */
    size_t chk = nr < 1024 ? nr : 1024;
    for (size_t i = 0; i < chk; i++) {
        if (buf[i] == '\0') { free(buf); return; }
    }

    LubeValue matches = LUBE_NOTHING == 0 ? lube->nothing() : lube->nothing();
    int has_matches = 0;
    size_t line_start = 0;
    int line_no = 1;
    while (line_start <= nr && *total < max_res) {
        size_t line_end = line_start;
        while (line_end < nr && buf[line_end] != '\n') line_end++;
        size_t llen = line_end - line_start;
        if (llen > 0 && buf[line_start + llen - 1] == '\r') llen--;

        const char *line = buf + line_start;
        size_t scan_off = 0;
        while (scan_off + qlen <= llen && *total < max_res) {
            const char *hit = find_substr(line + scan_off, llen - scan_off, q, qlen, case_sens);
            if (!hit) break;
            size_t col = (size_t)(hit - line);
            int ok = 1;
            if (whole_word) {
                if (col > 0 && is_word_char(line[col - 1])) ok = 0;
                if (col + qlen < llen && is_word_char(line[col + qlen])) ok = 0;
            }
            if (ok) {
                if (!has_matches) {
                    matches = lube->new_list(vm);
                    has_matches = 1;
                }
                LubeValue m = lube->new_object(vm);
                lube->object_set(vm, m, "line", lube->number_value((double)line_no));
                lube->object_set(vm, m, "col", lube->number_value((double)(col + 1)));
                lube->object_set(vm, m, "endCol", lube->number_value((double)(col + 1 + qlen)));
                size_t preview_len = llen > 300 ? 300 : llen;
                lube->object_set(vm, m, "text", lube->new_str(vm, line, preview_len));
                lube->list_push(matches, m);
                (*total)++;
            }
            scan_off = col + (qlen > 0 ? qlen : 1);
        }

        if (line_end >= nr) break;
        line_start = line_end + 1;
        line_no++;
    }

    if (has_matches) {
        LubeValue fobj = lube->new_object(vm);
        lube->object_set(vm, fobj, "file", lube->new_str(vm, rel, strlen(rel)));
        lube->object_set(vm, fobj, "matches", matches);
        lube->list_push(results, fobj);
    }
    free(buf);
}

static void search_walk_rec(LubeVM *vm, const char *root, const char *rel, const char *q, size_t qlen,
                            int case_sens, int whole_word, LubeValue results, size_t *total, size_t max_res) {
    if (*total >= max_res) return;
    char dirpath[4096];
    if (rel[0]) snprintf(dirpath, sizeof(dirpath), "%s/%s", root, rel);
    else snprintf(dirpath, sizeof(dirpath), "%s", root);
    DIR *d = opendir(dirpath);
    if (!d) return;
    struct dirent *ent;
    while ((ent = readdir(d)) != NULL && *total < max_res) {
        const char *name = ent->d_name;
        if (should_ignore_dir(name)) continue;
        char child_rel[4096], child_full[4096];
        if (rel[0]) snprintf(child_rel, sizeof(child_rel), "%s/%s", rel, name);
        else snprintf(child_rel, sizeof(child_rel), "%s", name);
        snprintf(child_full, sizeof(child_full), "%s/%s", root, child_rel);
        struct stat st;
        if (lstat(child_full, &st) != 0) continue;
        if (S_ISDIR(st.st_mode)) {
            search_walk_rec(vm, root, child_rel, q, qlen, case_sens, whole_word, results, total, max_res);
        } else if (S_ISREG(st.st_mode)) {
            search_file(vm, child_full, child_rel, q, qlen, case_sens, whole_word, results, total, max_res);
        }
    }
    closedir(d);
}

static LubeValue fn_workspace_search(LubeVM *vm, int argc, const LubeValue *argv) {
    size_t rlen = 0, qlen = 0;
    const char *root = lube->str(argv[0], &rlen);
    const char *q = lube->str(argv[1], &qlen);
    if (!root || !q) return lube->error(vm, "workspace_search(root, query, opts?) expects strings");
    LubeValue results = lube->new_list(vm);
    if (qlen == 0) return results;

    int case_sens = 0, whole_word = 0;
    size_t max_res = 2000;
    if (argc >= 3 && lube->kind(argv[2]) == LUBE_OBJECT) {
        LubeValue v;
        if (lube->object_get(vm, argv[2], "caseSensitive", &v)) case_sens = lube->truthy(v);
        if (lube->object_get(vm, argv[2], "wholeWord", &v)) whole_word = lube->truthy(v);
        if (lube->object_get(vm, argv[2], "maxResults", &v) && lube->kind(v) == LUBE_NUMBER)
            max_res = (size_t)lube->number(v);
    }
    size_t total = 0;
    search_walk_rec(vm, root, "", q, qlen, case_sens, whole_word, results, &total, max_res);
    return results;
}

/* =========================================================================
 * 6. Native macOS Desktop Window + WKWebView + NSMenu + Dialogs + Clipboard
 * ========================================================================= */
#if defined(__APPLE__)
typedef struct {
    char *kind;
    char *data;
    int win_id;
} NativeEv;

#define MAX_NATIVE_EVS 512
static NativeEv ev_queue[MAX_NATIVE_EVS];
static int ev_count = 0;

static void push_native_ev(const char *kind, const char *data, int win_id) {
    lube->lock_acquire(ev_lock);
    if (ev_count < MAX_NATIVE_EVS) {
        ev_queue[ev_count].kind = strdup(kind ? kind : "");
        ev_queue[ev_count].data = strdup(data ? data : "");
        ev_queue[ev_count].win_id = win_id;
        ev_count++;
    }
    lube->lock_release(ev_lock);
}
typedef struct { double x, y; } CPoint;
typedef struct { double w, h; } CSize;
typedef struct { CPoint origin; CSize size; } CRect;

#define SEND(fn_type) ((fn_type)objc_msgSend)
static SEL sel(const char *s) { return sel_registerName(s); }
static id cls(const char *c) { return (id)objc_getClass(c); }
static id send_id(id o, const char *s) { return SEND(id(*)(id, SEL))(o, sel(s)); }
static void send_void(id o, const char *s) { SEND(void (*)(id, SEL))(o, sel(s)); }
static void send_obj(id o, const char *s, id a) { SEND(void (*)(id, SEL, id))(o, sel(s), a); }
static void send_bool(id o, const char *s, int b) { SEND(void (*)(id, SEL, signed char))(o, sel(s), (signed char)b); }
static unsigned long get_ulong(id o, const char *s) { return SEND(unsigned long (*)(id, SEL))(o, sel(s)); }

static void *(*ar_push)(void);
static void (*ar_pop)(void *);
static id *ns_default_loop_mode;

static id ns_str(const char *utf8) {
    if (!utf8) utf8 = "";
    id s = SEND(id(*)(id, SEL, const char *))(cls("NSString"), sel("stringWithUTF8String:"), utf8);
    return s ? s : SEND(id(*)(id, SEL, const char *))(cls("NSString"), sel("stringWithUTF8String:"), "");
}

static const char *utf8_of(id ns) {
    if (!ns) return "";
    const char *s = SEND(const char *(*)(id, SEL))(ns, sel("UTF8String"));
    return s ? s : "";
}

#define MAX_WINS 16
typedef struct {
    int used;
    int open;
    int id;
    id win;
    id webview;
    int tb_active;
    int tb_blocked;
    double tb_height;
    int tb_nrects;
    double tb_x1[16];
    double tb_x2[16];
} MacWin;

static MacWin g_wins[MAX_WINS];
static int g_next_win_id = 1;
static id g_app = NULL;
static id g_bridge = NULL;
static id g_last_mouse_down_ev = NULL;
static int g_cocoa_ready = 0;

static void adjust_traffic_lights(id win) {
    if (!win) return;
    unsigned long smask = get_ulong(win, "styleMask");
    if (smask & (1UL << 14)) return; /* Native macOS fullscreen manages traffic lights */
    for (long bi = 0; bi <= 2; bi++) {
        id btn = SEND(id(*)(id, SEL, unsigned long))(win, sel("standardWindowButton:"), (unsigned long)bi);
        if (!btn) continue;
        id sv = send_id(btn, "superview");
        if (!sv) continue;
        CRect sv_b = SEND(CRect(*)(id, SEL))(sv, sel("bounds"));
        CRect bf = SEND(CRect(*)(id, SEL))(btn, sel("frame"));
        signed char flipped = SEND(signed char(*)(id, SEL))(sv, sel("isFlipped"));
        double target_top = (35.0 - bf.size.h) * 0.5;
        double new_x = 14.0 + (double)bi * 20.0;
        double new_y = flipped ? target_top : (sv_b.size.h - target_top - bf.size.h);
        CPoint pt = { new_x, new_y };
        SEND(void (*)(id, SEL, CPoint))(btn, sel("setFrameOrigin:"), pt);
    }
}

static signed char lcode_webview_accepts_first_mouse(id self, SEL _cmd, id event) {
    (void)self;
    (void)_cmd;
    (void)event;
    return 1;
}

static signed char lcode_webview_mouse_down_can_move_window(id self, SEL _cmd) {
    (void)self;
    (void)_cmd;
    return 0;
}

static void lcode_webview_mouse_down(id self, SEL _cmd, id event) {
    if (event) {
        send_id(event, "retain");
        if (g_last_mouse_down_ev) send_void(g_last_mouse_down_ev, "release");
        g_last_mouse_down_ev = event;

        MacWin *mw = NULL;
        for (int i = 0; i < MAX_WINS; i++) {
            if (g_wins[i].used && g_wins[i].open && g_wins[i].webview == self) {
                mw = &g_wins[i];
                break;
            }
        }
        if (mw && mw->win && mw->tb_active && !mw->tb_blocked && mw->tb_height > 10.0) {
            unsigned long smask = get_ulong(mw->win, "styleMask");
            if (!(smask & (1UL << 14))) {
                CPoint loc = SEND(CPoint(*)(id, SEL))(event, sel("locationInWindow"));
                CPoint vpt = SEND(CPoint(*)(id, SEL, CPoint, id))(self, sel("convertPoint:fromView:"), loc, NULL);
                CRect wb = SEND(CRect(*)(id, SEL))(self, sel("bounds"));
                signed char flipped = SEND(signed char(*)(id, SEL))(self, sel("isFlipped"));
                double top_y = flipped ? vpt.y : (wb.size.h - vpt.y);
                double x = vpt.x;
                /* Leave top 4pt and right 4pt free for native macOS window edge resizing */
                if (top_y >= 4.0 && top_y <= mw->tb_height && x >= 72.0 && x <= (wb.size.w - 4.0)) {
                    int hit_ctrl = 0;
                    for (int k = 0; k < mw->tb_nrects; k++) {
                        if (x >= (mw->tb_x1[k] - 3.0) && x <= (mw->tb_x2[k] + 3.0)) {
                            hit_ctrl = 1;
                            break;
                        }
                    }
                    if (!hit_ctrl) {
                        long clicks = SEND(long (*)(id, SEL))(event, sel("clickCount"));
                        if (clicks == 2) {
                            send_obj(mw->win, "performZoom:", NULL);
                            adjust_traffic_lights(mw->win);
                            return;
                        }
                        if (clicks == 1) {
                            send_obj(mw->win, "performWindowDragWithEvent:", event);
                            return;
                        }
                    }
                }
            }
        }
    }
    struct objc_super sup = { self, objc_getClass("WKWebView") };
    ((void (*)(struct objc_super *, SEL, id))objc_msgSendSuper)(&sup, _cmd, event);
}

static void bridge_on_menu(id self, SEL _cmd, id sender) {
    (void)self;
    (void)_cmd;
    if (!sender) return;
    id rep = send_id(sender, "representedObject");
    const char *cmd = utf8_of(rep);
    if (cmd && cmd[0]) push_native_ev("menu", cmd, 0);
}

static void bridge_on_script_msg(id self, SEL _cmd, id controller, id message) {
    (void)self;
    (void)_cmd;
    (void)controller;
    if (!message) return;
    id body = send_id(message, "body");
    id wv = send_id(message, "webView");
    int wid = 0;
    id win_obj = NULL;
    for (int i = 0; i < MAX_WINS; i++) {
        if (g_wins[i].used && g_wins[i].webview == wv) {
            wid = g_wins[i].id;
            win_obj = g_wins[i].win;
            break;
        }
    }
    const char *s = utf8_of(body);
    if (!s) return;
    if (strncmp(s, "__lcode_tb:", 11) == 0) {
        for (int i = 0; i < MAX_WINS; i++) {
            if (g_wins[i].used && g_wins[i].webview == wv) {
                const char *p = s + 11;
                int act = 0, blk = 0;
                double tbh = 35.0;
                int nread = 0;
                if (sscanf(p, "%d|%d|%lf|%n", &act, &blk, &tbh, &nread) >= 3) {
                    g_wins[i].tb_active = act;
                    g_wins[i].tb_blocked = blk;
                    g_wins[i].tb_height = tbh;
                    int nr = 0;
                    const char * cur = p + nread;
                    while (*cur && nr < 16) {
                        char *e1 = NULL, *e2 = NULL;
                        double x1 = strtod(cur, &e1);
                        if (!e1 || e1 == cur || *e1 != ',') break;
                        double x2 = strtod(e1 + 1, &e2);
                        if (!e2 || e2 == e1 + 1) break;
                        g_wins[i].tb_x1[nr] = x1;
                        g_wins[i].tb_x2[nr] = x2;
                        nr++;
                        if (*e2 == ';') cur = e2 + 1;
                        else break;
                    }
                    g_wins[i].tb_nrects = nr;
                }
                break;
            }
        }
        return;
    }
    if (strcmp(s, "__lcode_drag") == 0) {
        if (win_obj && g_last_mouse_down_ev) {
            unsigned long smask = get_ulong(win_obj, "styleMask");
            unsigned long btns = get_ulong(cls("NSEvent"), "pressedMouseButtons");
            if (!(smask & (1UL << 14)) && (btns & 1UL)) {
                send_obj(win_obj, "performWindowDragWithEvent:", g_last_mouse_down_ev);
                /* Synthesize matching mouseUp so WKWebView never retains a phantom pressed button */
                if (wv) {
                    CPoint loc = SEND(CPoint(*)(id, SEL))(g_last_mouse_down_ev, sel("locationInWindow"));
                    long wnum = SEND(long (*)(id, SEL))(win_obj, sel("windowNumber"));
                    double ts = SEND(double (*)(id, SEL))(g_last_mouse_down_ev, sel("timestamp")) + 0.02;
                    id up_ev = SEND(id(*)(id, SEL, unsigned long, CPoint, unsigned long, double, long, id, short, long, float))(
                        cls("NSEvent"),
                        sel("mouseEventWithType:location:modifierFlags:timestamp:windowNumber:context:eventNumber:clickCount:pressure:"),
                        2UL /* NSEventTypeLeftMouseUp */, loc, 0UL, ts, wnum, NULL, (short)0, 1L, 0.0f);
                    if (up_ev) {
                        struct objc_super sup = { wv, objc_getClass("WKWebView") };
                        ((void (*)(struct objc_super *, SEL, id))objc_msgSendSuper)(&sup, sel("mouseUp:"), up_ev);
                    }
                }
            }
        }
        return;
    }
    if (strcmp(s, "__lcode_zoom") == 0) {
        if (win_obj) {
            send_obj(win_obj, "performZoom:", NULL);
            adjust_traffic_lights(win_obj);
        }
        return;
    }
    push_native_ev("ipc", s, wid);
}

static void bridge_window_layout_sync(id self, SEL _cmd, id notif) {
    (void)self;
    (void)_cmd;
    if (!notif) return;
    id w = send_id(notif, "object");
    if (w) adjust_traffic_lights(w);
}

static void bridge_window_will_close(id self, SEL _cmd, id notif) {
    (void)self;
    (void)_cmd;
    if (!notif) return;
    id w = send_id(notif, "object");
    for (int i = 0; i < MAX_WINS; i++) {
        if (g_wins[i].used && g_wins[i].win == w) {
            g_wins[i].open = 0;
            push_native_ev("window_close", "", g_wins[i].id);
            break;
        }
    }
}

static void bridge_app_open_files(id self, SEL _cmd, id app, id filenames) {
    (void)self;
    (void)_cmd;
    if (filenames) {
        unsigned long n = get_ulong(filenames, "count");
        for (unsigned long i = 0; i < n; i++) {
            id fn = SEND(id(*)(id, SEL, unsigned long))(filenames, sel("objectAtIndex:"), i);
            const char *s = utf8_of(fn);
            if (s && s[0]) push_native_ev("open_path", s, 0);
        }
    }
    if (app) {
        SEND(void (*)(id, SEL, long))(app, sel("replyToOpenOrPrint:"), 0 /* NSApplicationDelegateReplySuccess */);
    }
}

static signed char bridge_app_open_file(id self, SEL _cmd, id app, id filename) {
    (void)self;
    (void)_cmd;
    (void)app;
    const char *s = utf8_of(filename);
    if (s && s[0]) {
        push_native_ev("open_path", s, 0);
        return 1;
    }
    return 0;
}

static id bridge_app_dock_menu(id self, SEL _cmd, id app) {
    (void)self;
    (void)_cmd;
    (void)app;
    id dmenu = SEND(id(*)(id, SEL, id))(send_id(cls("NSMenu"), "alloc"), sel("initWithTitle:"), ns_str("Dock"));
    id nw_item = SEND(id(*)(id, SEL, id, SEL, id))(
        send_id(cls("NSMenuItem"), "alloc"),
        sel("initWithTitle:action:keyEquivalent:"), ns_str("New Window"), sel("onMenuItem:"), ns_str(""));
    if (g_bridge) send_obj(nw_item, "setTarget:", g_bridge);
    send_obj(nw_item, "setRepresentedObject:", ns_str("workbench.action.newWindow"));
    send_obj(dmenu, "addItem:", nw_item);
    return dmenu;
}

static void bridge_js_alert(id self, SEL _cmd, id wv, id msg, id frame, id completion) {
    (void)self; (void)_cmd; (void)wv; (void)frame;
    void *pool = ar_push();
    id alert = send_id(send_id(cls("NSAlert"), "alloc"), "init");
    send_obj(alert, "setMessageText:", msg ? msg : ns_str("Lube Code"));
    SEND(id(*)(id, SEL, id))(alert, sel("addButtonWithTitle:"), ns_str("OK"));
    SEND(long(*)(id, SEL))(alert, sel("runModal"));
    if (completion) ((void (^)(void))completion)();
    ar_pop(pool);
}

static void bridge_js_confirm(id self, SEL _cmd, id wv, id msg, id frame, id completion) {
    (void)self; (void)_cmd; (void)wv; (void)frame;
    void *pool = ar_push();
    id alert = send_id(send_id(cls("NSAlert"), "alloc"), "init");
    send_obj(alert, "setMessageText:", msg ? msg : ns_str("Confirm"));
    SEND(id(*)(id, SEL, id))(alert, sel("addButtonWithTitle:"), ns_str("OK"));
    SEND(id(*)(id, SEL, id))(alert, sel("addButtonWithTitle:"), ns_str("Cancel"));
    long resp = SEND(long(*)(id, SEL))(alert, sel("runModal"));
    if (completion) ((void (^)(signed char))completion)(resp == 1000L ? 1 : 0);
    ar_pop(pool);
}

static void bridge_js_prompt(id self, SEL _cmd, id wv, id prompt, id def_text, id frame, id completion) {
    (void)self; (void)_cmd; (void)wv; (void)frame;
    void *pool = ar_push();
    id alert = send_id(send_id(cls("NSAlert"), "alloc"), "init");
    send_obj(alert, "setMessageText:", prompt ? prompt : ns_str("Input"));
    SEND(id(*)(id, SEL, id))(alert, sel("addButtonWithTitle:"), ns_str("OK"));
    SEND(id(*)(id, SEL, id))(alert, sel("addButtonWithTitle:"), ns_str("Cancel"));
    CRect tf_r = {{0, 0}, {320, 24}};
    id tf = SEND(id(*)(id, SEL, CRect))(send_id(cls("NSTextField"), "alloc"), sel("initWithFrame:"), tf_r);
    if (def_text) send_obj(tf, "setStringValue:", def_text);
    send_obj(alert, "setAccessoryView:", tf);
    id win = send_id(alert, "window");
    if (win) send_obj(win, "setInitialFirstResponder:", tf);
    long resp = SEND(long(*)(id, SEL))(alert, sel("runModal"));
    id out = (resp == 1000L) ? send_id(tf, "stringValue") : NULL;
    if (completion) ((void (^)(id))completion)(out);
    ar_pop(pool);
}

static int ensure_cocoa(void) {
    if (g_cocoa_ready) return g_cocoa_ready > 0;
    if (!pthread_main_np()) return 0;

    void *objc = dlopen("/usr/lib/libobjc.A.dylib", RTLD_LAZY | RTLD_GLOBAL);
    void *appkit = dlopen("/System/Library/Frameworks/AppKit.framework/AppKit", RTLD_LAZY | RTLD_GLOBAL);
    void *webkit = dlopen("/System/Library/Frameworks/WebKit.framework/WebKit", RTLD_LAZY | RTLD_GLOBAL);
    void *found = dlopen("/System/Library/Frameworks/Foundation.framework/Foundation", RTLD_LAZY | RTLD_GLOBAL);
    if (!objc || !appkit || !webkit || !found) {
        g_cocoa_ready = -1;
        return 0;
    }
    void *p_push = dlsym(objc, "objc_autoreleasePoolPush");
    void *p_pop = dlsym(objc, "objc_autoreleasePoolPop");
    memcpy(&ar_push, &p_push, sizeof(ar_push));
    memcpy(&ar_pop, &p_pop, sizeof(ar_pop));
    ns_default_loop_mode = (id *)dlsym(found, "NSDefaultRunLoopMode");
    if (!ar_push || !ar_pop || !ns_default_loop_mode) {
        g_cocoa_ready = -1;
        return 0;
    }

    void *pool = ar_push();
    g_app = send_id(cls("NSApplication"), "sharedApplication");
    SEND(void (*)(id, SEL, long))(g_app, sel("setActivationPolicy:"), 0 /* Regular */);
    send_bool(cls("NSWindow"), "setAllowsAutomaticWindowTabbing:", 0);

    Class wvcls = objc_getClass("LCodeWebView");
    if (!wvcls && objc_getClass("WKWebView")) {
        wvcls = objc_allocateClassPair(objc_getClass("WKWebView"), "LCodeWebView", 0);
        if (wvcls) {
            class_addMethod(wvcls, sel("acceptsFirstMouse:"), (IMP)lcode_webview_accepts_first_mouse, "B@:@");
            class_addMethod(wvcls, sel("mouseDownCanMoveWindow"), (IMP)lcode_webview_mouse_down_can_move_window, "B@:");
            class_addMethod(wvcls, sel("mouseDown:"), (IMP)lcode_webview_mouse_down, "v@:@");
            objc_registerClassPair(wvcls);
        }
    }

    Class bcls = objc_getClass("LCodeNativeBridge");
    if (!bcls) {
        bcls = objc_allocateClassPair(objc_getClass("NSObject"), "LCodeNativeBridge", 0);
        class_addMethod(bcls, sel("onMenuItem:"), (IMP)bridge_on_menu, "v@:@");
        class_addMethod(bcls, sel("userContentController:didReceiveScriptMessage:"), (IMP)bridge_on_script_msg, "v@:@@");
        class_addMethod(bcls, sel("windowWillClose:"), (IMP)bridge_window_will_close, "v@:@");
        class_addMethod(bcls, sel("windowDidResize:"), (IMP)bridge_window_layout_sync, "v@:@");
        class_addMethod(bcls, sel("windowDidBecomeKey:"), (IMP)bridge_window_layout_sync, "v@:@");
        class_addMethod(bcls, sel("windowDidExitFullScreen:"), (IMP)bridge_window_layout_sync, "v@:@");
        class_addMethod(bcls, sel("application:openFiles:"), (IMP)bridge_app_open_files, "v@:@@");
        class_addMethod(bcls, sel("application:openFile:"), (IMP)bridge_app_open_file, "B@:@@");
        class_addMethod(bcls, sel("applicationDockMenu:"), (IMP)bridge_app_dock_menu, "@@:@");
        class_addMethod(bcls, sel("webView:runJavaScriptAlertPanelWithMessage:initiatedByFrame:completionHandler:"), (IMP)bridge_js_alert, "v@:@@@@");
        class_addMethod(bcls, sel("webView:runJavaScriptConfirmPanelWithMessage:initiatedByFrame:completionHandler:"), (IMP)bridge_js_confirm, "v@:@@@@");
        class_addMethod(bcls, sel("webView:runJavaScriptTextInputPanelWithPrompt:defaultText:initiatedByFrame:completionHandler:"), (IMP)bridge_js_prompt, "v@:@@@@@");
        objc_registerClassPair(bcls);
    }
    g_bridge = send_id(send_id((id)bcls, "alloc"), "init");
    send_obj(g_app, "setDelegate:", g_bridge);
    send_void(g_app, "finishLaunching");

    /* Set official Lube Code Retina macOS Dock & App Switcher icon */
    {
        const char *env_app = getenv("LCODE_HOME_APP");
        char env_icns[1024];
        env_icns[0] = '\0';
        if (env_app && env_app[0]) {
            snprintf(env_icns, sizeof(env_icns), "%s/resources/LubeCode.icns", env_app);
        }
        id bundle = send_id(cls("NSBundle"), "mainBundle");
        id b_icns = bundle ? SEND(id(*)(id, SEL, id, id))(bundle, sel("pathForResource:ofType:"), ns_str("LubeCode"), ns_str("icns")) : NULL;
        const char *b_path = b_icns ? utf8_of(b_icns) : "";

        const char *candidates[6];
        int nc = 0;
        if (b_path && b_path[0]) candidates[nc++] = b_path;
        if (env_icns[0]) candidates[nc++] = env_icns;
        candidates[nc++] = "resources/LubeCode.icns";
        candidates[nc++] = "/Volumes/1tb_External/dev/lube-code/resources/LubeCode.icns";
        candidates[nc++] = "/Applications/Lube Code.app/Contents/Resources/LubeCode.icns";

        for (int ci = 0; ci < nc; ci++) {
            if (access(candidates[ci], R_OK) == 0) {
                id img = SEND(id(*)(id, SEL, id))(send_id(cls("NSImage"), "alloc"), sel("initWithContentsOfFile:"), ns_str(candidates[ci]));
                if (img) {
                    SEND(void (*)(id, SEL, id))(g_app, sel("setApplicationIconImage:"), img);
                    break;
                }
            }
        }
    }
    ar_pop(pool);

    g_cocoa_ready = 1;
    return 1;
}

static MacWin *find_win(int wid) {
    if (wid == 0 && g_app) {
        id key_w = send_id(g_app, "keyWindow");
        if (key_w) {
            for (int i = 0; i < MAX_WINS; i++) {
                if (g_wins[i].used && g_wins[i].open && g_wins[i].win == key_w) return &g_wins[i];
            }
        }
    }
    for (int i = 0; i < MAX_WINS; i++) {
        if (g_wins[i].used && g_wins[i].open && (wid == 0 || g_wins[i].id == wid)) return &g_wins[i];
    }
    return NULL;
}

static void key_equiv_to_utf8(const char *k, char out[8]) {
    out[0] = '\0';
    if (!k || !k[0]) return;
    if (strlen(k) == 1) {
        out[0] = (char)tolower((unsigned char)k[0]);
        out[1] = '\0';
        return;
    }
    unsigned cp = 0;
    if (strcasecmp(k, "f1") == 0) cp = 0xF704;
    else if (strcasecmp(k, "f2") == 0) cp = 0xF705;
    else if (strcasecmp(k, "f3") == 0) cp = 0xF706;
    else if (strcasecmp(k, "f4") == 0) cp = 0xF707;
    else if (strcasecmp(k, "f5") == 0) cp = 0xF708;
    else if (strcasecmp(k, "f6") == 0) cp = 0xF709;
    else if (strcasecmp(k, "f7") == 0) cp = 0xF70A;
    else if (strcasecmp(k, "f8") == 0) cp = 0xF70B;
    else if (strcasecmp(k, "f9") == 0) cp = 0xF70C;
    else if (strcasecmp(k, "f10") == 0) cp = 0xF70D;
    else if (strcasecmp(k, "f11") == 0) cp = 0xF70E;
    else if (strcasecmp(k, "f12") == 0) cp = 0xF70F;
    else if (strcasecmp(k, "up") == 0) cp = 0xF700;
    else if (strcasecmp(k, "down") == 0) cp = 0xF701;
    else if (strcasecmp(k, "left") == 0) cp = 0xF702;
    else if (strcasecmp(k, "right") == 0) cp = 0xF703;
    else if (strcasecmp(k, "enter") == 0 || strcasecmp(k, "return") == 0) { strcpy(out, "\r"); return; }
    else if (strcasecmp(k, "backspace") == 0) { strcpy(out, "\x08"); return; }
    else if (strcasecmp(k, "tab") == 0) { strcpy(out, "\t"); return; }
    else if (strcasecmp(k, "escape") == 0) { strcpy(out, "\x1b"); return; }

    if (cp >= 0xF700) {
        out[0] = (char)(0xE0 | (cp >> 12));
        out[1] = (char)(0x80 | ((cp >> 6) & 0x3F));
        out[2] = (char)(0x80 | (cp & 0x3F));
        out[3] = '\0';
    }
}

static id build_nsmenu(LubeVM *vm, const char *title, LubeValue items_list) {
    id menu = SEND(id(*)(id, SEL, id))(send_id(cls("NSMenu"), "alloc"), sel("initWithTitle:"), ns_str(title));
    send_bool(menu, "setAutoenablesItems:", 0);
    size_t n = lube->kind(items_list) == LUBE_LIST ? lube->list_len(items_list) : 0;
    for (size_t i = 0; i < n; i++) {
        LubeValue it = lube->list_get(items_list, i);
        if (lube->kind(it) != LUBE_OBJECT) continue;
        LubeValue sep_v;
        if (lube->object_get(vm, it, "separator", &sep_v) && lube->truthy(sep_v)) {
            send_obj(menu, "addItem:", send_id(cls("NSMenuItem"), "separatorItem"));
            continue;
        }
        LubeValue lbl_v;
        const char *label = "";
        if (lube->object_get(vm, it, "label", &lbl_v)) label = lube->str(lbl_v, NULL);
        if (!label) label = "";

        LubeValue sub_v;
        if (lube->object_get(vm, it, "submenu", &sub_v) && lube->kind(sub_v) == LUBE_LIST) {
            id mitem = SEND(id(*)(id, SEL, id, SEL, id))(
                send_id(cls("NSMenuItem"), "alloc"),
                sel("initWithTitle:action:keyEquivalent:"), ns_str(label), NULL, ns_str(""));
            id child = build_nsmenu(vm, label, sub_v);
            send_obj(mitem, "setSubmenu:", child);
            send_obj(menu, "addItem:", mitem);
            LubeValue role_v;
            if (lube->object_get(vm, it, "role", &role_v)) {
                const char *rs = lube->str(role_v, NULL);
                if (rs && strcmp(rs, "services") == 0 && g_app) {
                    send_obj(g_app, "setServicesMenu:", child);
                }
            }
            continue;
        }

        const char *selector_str = NULL;
        LubeValue sel_v;
        if (lube->object_get(vm, it, "selector", &sel_v)) selector_str = lube->str(sel_v, NULL);

        const char *command_str = NULL;
        LubeValue cmd_v;
        if (lube->object_get(vm, it, "command", &cmd_v)) command_str = lube->str(cmd_v, NULL);

        char keq[8] = {0};
        LubeValue key_v;
        if (lube->object_get(vm, it, "key", &key_v)) {
            const char *ks = lube->str(key_v, NULL);
            if (ks) key_equiv_to_utf8(ks, keq);
        }

        unsigned long mask = 0;
        LubeValue mods_v;
        if (lube->object_get(vm, it, "mods", &mods_v) && lube->kind(mods_v) == LUBE_LIST) {
            size_t mn = lube->list_len(mods_v);
            for (size_t k = 0; k < mn; k++) {
                const char *ms = lube->str(lube->list_get(mods_v, k), NULL);
                if (!ms) continue;
                if (strcasecmp(ms, "shift") == 0) mask |= (1UL << 17);
                else if (strcasecmp(ms, "ctrl") == 0 || strcasecmp(ms, "control") == 0) mask |= (1UL << 18);
                else if (strcasecmp(ms, "alt") == 0 || strcasecmp(ms, "opt") == 0 || strcasecmp(ms, "option") == 0) mask |= (1UL << 19);
                else if (strcasecmp(ms, "cmd") == 0 || strcasecmp(ms, "meta") == 0) mask |= (1UL << 20);
            }
        }

        SEL act = NULL;
        id target = NULL;
        if (selector_str && selector_str[0]) {
            act = sel(selector_str);
            target = NULL; /* First responder (WKWebView or NSApp) */
        } else if (command_str && command_str[0]) {
            act = sel("onMenuItem:");
            target = g_bridge;
        }

        id mitem = SEND(id(*)(id, SEL, id, SEL, id))(
            send_id(cls("NSMenuItem"), "alloc"),
            sel("initWithTitle:action:keyEquivalent:"), ns_str(label), act, ns_str(keq));
        SEND(void (*)(id, SEL, unsigned long))(mitem, sel("setKeyEquivalentModifierMask:"), mask);
        if (target) send_obj(mitem, "setTarget:", target);
        if (command_str && command_str[0]) send_obj(mitem, "setRepresentedObject:", ns_str(command_str));

        LubeValue en_v;
        if (lube->object_get(vm, it, "enabled", &en_v)) send_bool(mitem, "setEnabled:", lube->truthy(en_v));
        else send_bool(mitem, "setEnabled:", 1);

        LubeValue chk_v;
        if (lube->object_get(vm, it, "checked", &chk_v) && lube->truthy(chk_v)) {
            SEND(void (*)(id, SEL, long))(mitem, sel("setState:"), 1);
        }

        LubeValue icon_v;
        if (lube->object_get(vm, it, "icon", &icon_v)) {
            const char *iname = lube->str(icon_v, NULL);
            SEL sf_sel = sel("imageWithSystemSymbolName:accessibilityDescription:");
            if (iname && iname[0] && SEND(signed char (*)(id, SEL, SEL))(cls("NSImage"), sel("respondsToSelector:"), sf_sel)) {
                id img = SEND(id(*)(id, SEL, id, id))(cls("NSImage"), sf_sel, ns_str(iname), NULL);
                if (img) {
                    send_bool(img, "setTemplate:", 1);
                    send_obj(mitem, "setImage:", img);
                }
            }
        }
        send_obj(menu, "addItem:", mitem);
    }
    return menu;
}
#endif /* __APPLE__ */

static LubeValue fn_window_open(LubeVM *vm, int argc, const LubeValue *argv) {
#if defined(__APPLE__)
    const char *url = lube->str(argv[0], NULL);
    const char *title = (argc >= 2 && lube->kind(argv[1]) == LUBE_STR) ? lube->str(argv[1], NULL) : "Lube Code";
    double w = (argc >= 3 && lube->kind(argv[2]) == LUBE_NUMBER) ? lube->number(argv[2]) : 1440.0;
    double h = (argc >= 4 && lube->kind(argv[3]) == LUBE_NUMBER) ? lube->number(argv[3]) : 810.0;
    if (!url) return lube->error(vm, "window_open() needs a URL str");
    if (!ensure_cocoa()) return lube->error(vm, "window_open() cannot initialize macOS AppKit/WebKit");

    int slot = -1;
    for (int i = 0; i < MAX_WINS; i++) {
        if (!g_wins[i].used || !g_wins[i].open) { slot = i; break; }
    }
    if (slot < 0) return lube->error(vm, "too many windows open");

    void *pool = ar_push();
    CRect rect = {{0, 0}, {w, h}};
    /* Titled (1) | Closable (2) | Miniaturizable (4) | Resizable (8) | FullSizeContentView (1<<15) */
    unsigned long style = 1UL | 2UL | 4UL | 8UL | (1UL << 15);
    id win = SEND(id(*)(id, SEL, CRect, unsigned long, unsigned long, signed char))(
        send_id(cls("NSWindow"), "alloc"),
        sel("initWithContentRect:styleMask:backing:defer:"), rect, style, 2UL, 0);
    send_bool(win, "setReleasedWhenClosed:", 0);
    send_bool(win, "setTitlebarAppearsTransparent:", 1);
    SEND(void (*)(id, SEL, long))(win, sel("setTitleVisibility:"), 1 /* NSWindowTitleHidden */);
    SEND(void (*)(id, SEL, unsigned long))(win, sel("setCollectionBehavior:"), 1UL << 7); /* FullScreenPrimary */
    send_obj(win, "setTitle:", ns_str(title));
    send_obj(win, "setDelegate:", g_bridge);

    id dark_app = SEND(id(*)(id, SEL, id))(cls("NSAppearance"), sel("appearanceNamed:"), ns_str("NSAppearanceNameDarkAqua"));
    if (dark_app) send_obj(win, "setAppearance:", dark_app);
    id bg = SEND(id(*)(id, SEL, double, double, double, double))(
        cls("NSColor"), sel("colorWithSRGBRed:green:blue:alpha:"), 0.071, 0.075, 0.078, 1.0);
    send_obj(win, "setBackgroundColor:", bg);

    id cfg = send_id(send_id(cls("WKWebViewConfiguration"), "alloc"), "init");
    id prefs = send_id(cfg, "preferences");
    id yes_num = SEND(id(*)(id, SEL, signed char))(cls("NSNumber"), sel("numberWithBool:"), 1);
    id no_num = SEND(id(*)(id, SEL, signed char))(cls("NSNumber"), sel("numberWithBool:"), 0);
    if (prefs) SEND(void (*)(id, SEL, id, id))(prefs, sel("setValue:forKey:"), yes_num, ns_str("developerExtrasEnabled"));

    id ucc = send_id(cfg, "userContentController");
    SEND(void (*)(id, SEL, id, id))(ucc, sel("addScriptMessageHandler:name:"), g_bridge, ns_str("lcode"));

    id wv_class = cls("LCodeWebView");
    if (!wv_class) wv_class = cls("WKWebView");
    id wv = SEND(id(*)(id, SEL, CRect, id))(
        send_id(wv_class, "alloc"), sel("initWithFrame:configuration:"), rect, cfg);
    SEND(void (*)(id, SEL, unsigned long))(wv, sel("setAutoresizingMask:"), 2UL | 16UL);
    SEND(void (*)(id, SEL, id, id))(wv, sel("setValue:forKey:"), no_num, ns_str("drawsBackground"));

    send_obj(win, "setContentView:", wv);
    send_obj(wv, "setUIDelegate:", g_bridge);
    send_void(win, "center");

    id nsurl = SEND(id(*)(id, SEL, id))(cls("NSURL"), sel("URLWithString:"), ns_str(url));
    id req = SEND(id(*)(id, SEL, id))(cls("NSURLRequest"), sel("requestWithURL:"), nsurl);
    SEND(id(*)(id, SEL, id))(wv, sel("loadRequest:"), req);

    send_obj(win, "makeKeyAndOrderFront:", NULL);
    adjust_traffic_lights(win);
    send_bool(g_app, "activateIgnoringOtherApps:", 1);
    send_obj(win, "makeFirstResponder:", wv);

    int wid = g_next_win_id++;
    g_wins[slot].used = 1;
    g_wins[slot].open = 1;
    g_wins[slot].id = wid;
    g_wins[slot].win = win;
    g_wins[slot].webview = wv;
    g_wins[slot].tb_active = 0;
    g_wins[slot].tb_blocked = 0;
    g_wins[slot].tb_height = 35.0;
    g_wins[slot].tb_nrects = 0;
    ar_pop(pool);
    return lube->number_value((double)wid);
#else
    (void)vm;
    const char *url = (argc >= 1) ? lube->str(argv[0], NULL) : NULL;
    if (url && url[0] && !getenv("LUBE_HEADLESS")) {
        char cmd[1024];
#ifdef _WIN32
        snprintf(cmd, sizeof(cmd), "start \"\" msedge --app=\"%s\" 2>NUL || start \"\" \"%s\"", url, url);
#else
        if (getenv("DISPLAY") || getenv("WAYLAND_DISPLAY")) {
            snprintf(cmd, sizeof(cmd), "(chromium --app=\"%s\" || google-chrome --app=\"%s\" || xdg-open \"%s\") >/dev/null 2>&1 &", url, url, url);
            (void)system(cmd);
        }
        cmd[0] = '\0';
#endif
        if (cmd[0]) (void)system(cmd);
    }
    return lube->number_value(1.0);
#endif
}

static LubeValue fn_window_pump(LubeVM *vm, int argc, const LubeValue *argv) {
#if defined(__APPLE__)
    double timeout_ms = (argc >= 1 && lube->kind(argv[0]) == LUBE_NUMBER) ? lube->number(argv[0]) : 0.0;
    if (g_cocoa_ready > 0) {
        void *pool = ar_push();
        id until = timeout_ms > 0
                       ? SEND(id(*)(id, SEL, double))(cls("NSDate"), sel("dateWithTimeIntervalSinceNow:"), timeout_ms / 1000.0)
                       : send_id(cls("NSDate"), "distantPast");
        id past = send_id(cls("NSDate"), "distantPast");
        for (int first = 1;; first = 0) {
            id ev = SEND(id(*)(id, SEL, unsigned long long, id, id, signed char))(
                g_app, sel("nextEventMatchingMask:untilDate:inMode:dequeue:"), ~0ULL, first ? until : past,
                *ns_default_loop_mode, 1);
            if (!ev) break;
            send_obj(g_app, "sendEvent:", ev);
        }
        send_void(g_app, "updateWindows");
        ar_pop(pool);
    }
    LubeValue list = lube->new_list(vm);
    lube->lock_acquire(ev_lock);
    for (int i = 0; i < ev_count; i++) {
        LubeValue o = lube->new_object(vm);
        lube->object_set(vm, o, "kind", lube->new_str(vm, ev_queue[i].kind, strlen(ev_queue[i].kind)));
        lube->object_set(vm, o, "data", lube->new_str(vm, ev_queue[i].data, strlen(ev_queue[i].data)));
        lube->object_set(vm, o, "winId", lube->number_value((double)ev_queue[i].win_id));
        lube->list_push(list, o);
        free(ev_queue[i].kind);
        free(ev_queue[i].data);
    }
    ev_count = 0;
    lube->lock_release(ev_lock);
    return list;
#else
    (void)argc;
    (void)argv;
    return lube->new_list(vm);
#endif
}

static LubeValue fn_window_eval(LubeVM *vm, int argc, const LubeValue *argv) {
#if defined(__APPLE__)
    (void)argc;
    int wid = (int)lube->number(argv[0]);
    const char *js = lube->str(argv[1], NULL);
    if (!js) return lube->error(vm, "window_eval() expects JS str");
    MacWin *mw = find_win(wid);
    if (!mw || !mw->open) return lube->boolean(0);
    void *pool = ar_push();
    SEND(void (*)(id, SEL, id, id))(mw->webview, sel("evaluateJavaScript:completionHandler:"), ns_str(js), NULL);
    ar_pop(pool);
    return lube->boolean(1);
#else
    (void)vm;
    (void)argc;
    (void)argv;
    return lube->boolean(0);
#endif
}

static LubeValue fn_window_set_title(LubeVM *vm, int argc, const LubeValue *argv) {
#if defined(__APPLE__)
    (void)vm;
    (void)argc;
    int wid = (int)lube->number(argv[0]);
    const char *title = lube->str(argv[1], NULL);
    MacWin *mw = find_win(wid);
    if (!mw || !mw->open || !title) return lube->boolean(0);
    void *pool = ar_push();
    send_obj(mw->win, "setTitle:", ns_str(title));
    adjust_traffic_lights(mw->win);
    ar_pop(pool);
    return lube->boolean(1);
#else
    (void)vm;
    (void)argc;
    (void)argv;
    return lube->boolean(0);
#endif
}

static LubeValue fn_window_set_appearance(LubeVM *vm, int argc, const LubeValue *argv) {
#if defined(__APPLE__)
    (void)vm;
    int wid = (int)lube->number(argv[0]);
    int is_dark = lube->truthy(argv[1]);
    double r = argc >= 3 ? lube->number(argv[2]) : (is_dark ? 0.071 : 0.96);
    double g = argc >= 4 ? lube->number(argv[3]) : (is_dark ? 0.075 : 0.96);
    double b = argc >= 5 ? lube->number(argv[4]) : (is_dark ? 0.078 : 0.96);
    MacWin *mw = find_win(wid);
    if (!mw || !mw->open) return lube->boolean(0);
    void *pool = ar_push();
    const char *aname = is_dark ? "NSAppearanceNameDarkAqua" : "NSAppearanceNameAqua";
    id app = SEND(id(*)(id, SEL, id))(cls("NSAppearance"), sel("appearanceNamed:"), ns_str(aname));
    if (app) send_obj(mw->win, "setAppearance:", app);
    id bg = SEND(id(*)(id, SEL, double, double, double, double))(
        cls("NSColor"), sel("colorWithSRGBRed:green:blue:alpha:"), r, g, b, 1.0);
    send_obj(mw->win, "setBackgroundColor:", bg);
    ar_pop(pool);
    return lube->boolean(1);
#else
    (void)vm;
    (void)argc;
    (void)argv;
    return lube->boolean(0);
#endif
}

static LubeValue fn_window_action(LubeVM *vm, int argc, const LubeValue *argv) {
#if defined(__APPLE__)
    (void)vm;
    (void)argc;
    int wid = (int)lube->number(argv[0]);
    const char *act = lube->str(argv[1], NULL);
    if (!act) return lube->boolean(0);
    if (strcmp(act, "front") == 0 || strcmp(act, "bringAllToFront") == 0) {
        if (!g_app) return lube->boolean(0);
        void *pool = ar_push();
        send_obj(g_app, "arrangeInFront:", NULL);
        send_bool(g_app, "activateIgnoringOtherApps:", 1);
        ar_pop(pool);
        return lube->boolean(1);
    }
    MacWin *mw = find_win(wid);
    if (!mw || !mw->open) return lube->boolean(0);
    void *pool = ar_push();
    if (strcmp(act, "minimize") == 0) send_obj(mw->win, "performMiniaturize:", NULL);
    else if (strcmp(act, "zoom") == 0) send_obj(mw->win, "performZoom:", NULL);
    else if (strcmp(act, "fullscreen") == 0) send_obj(mw->win, "toggleFullScreen:", NULL);
    else if (strcmp(act, "center") == 0) send_void(mw->win, "center");
    else if (strcmp(act, "tileLeft") == 0 || strcmp(act, "tileRight") == 0 || strcmp(act, "maximize") == 0) {
        id scr = send_id(mw->win, "screen");
        if (!scr) scr = send_id(cls("NSScreen"), "mainScreen");
        if (scr) {
            CRect vf = SEND(CRect(*)(id, SEL))(scr, sel("visibleFrame"));
            CRect target = vf;
            if (strcmp(act, "tileLeft") == 0) {
                target.size.w = floor(vf.size.w * 0.5);
            } else if (strcmp(act, "tileRight") == 0) {
                double half = floor(vf.size.w * 0.5);
                target.origin.x = vf.origin.x + half;
                target.size.w = vf.size.w - half;
            }
            SEND(void (*)(id, SEL, CRect, signed char, signed char))(
                mw->win, sel("setFrame:display:animate:"), target, 1, 1);
        }
    } else if (strcmp(act, "focus") == 0) {
        send_obj(mw->win, "makeKeyAndOrderFront:", NULL);
        send_bool(g_app, "activateIgnoringOtherApps:", 1);
    } else if (strcmp(act, "close") == 0) {
        mw->open = 0;
        send_void(mw->win, "close");
    } else if (strcmp(act, "reload") == 0) {
        SEND(id(*)(id, SEL))(mw->webview, sel("reload"));
    } else if (strncmp(act, "nativeEdit:", 11) == 0) {
        const char *ename = act + 11;
        const char *sel_name = NULL;
        if (strcmp(ename, "undo") == 0) sel_name = "undo:";
        else if (strcmp(ename, "redo") == 0) sel_name = "redo:";
        else if (strcmp(ename, "cut") == 0) sel_name = "cut:";
        else if (strcmp(ename, "copy") == 0) sel_name = "copy:";
        else if (strcmp(ename, "paste") == 0) sel_name = "paste:";
        else if (strcmp(ename, "selectAll") == 0) sel_name = "selectAll:";
        if (sel_name && g_app) {
            SEND(signed char (*)(id, SEL, SEL, id, id))(g_app, sel("sendAction:to:from:"), sel(sel_name), NULL, NULL);
        } else {
            ar_pop(pool);
            return lube->boolean(0);
        }
    }
    ar_pop(pool);
    return lube->boolean(1);
#else
    (void)vm;
    (void)argc;
    (void)argv;
    return lube->boolean(0);
#endif
}

static LubeValue fn_window_list(LubeVM *vm, int argc, const LubeValue *argv) {
    (void)argc;
    (void)argv;
    LubeValue list = lube->new_list(vm);
#if defined(__APPLE__)
    void *pool = ar_push();
    id key_w = g_app ? send_id(g_app, "keyWindow") : NULL;
    for (int i = 0; i < MAX_WINS; i++) {
        if (g_wins[i].used && g_wins[i].open && g_wins[i].win) {
            LubeValue o = lube->new_object(vm);
            const char *t = utf8_of(send_id(g_wins[i].win, "title"));
            lube->object_set(vm, o, "id", lube->number_value((double)g_wins[i].id));
            lube->object_set(vm, o, "title", lube->new_str(vm, t, strlen(t)));
            lube->object_set(vm, o, "active", lube->boolean(g_wins[i].win == key_w));
            lube->list_push(list, o);
        }
    }
    ar_pop(pool);
#endif
    return list;
}

static LubeValue fn_window_count(LubeVM *vm, int argc, const LubeValue *argv) {
    (void)vm;
    (void)argc;
    (void)argv;
    int cnt = 0;
#if defined(__APPLE__)
    for (int i = 0; i < MAX_WINS; i++) {
        if (g_wins[i].used && g_wins[i].open) cnt++;
    }
#endif
    return lube->number_value((double)cnt);
}

static LubeValue fn_window_snapshot(LubeVM *vm, int argc, const LubeValue *argv) {
#if defined(__APPLE__)
    int wid = (int)lube->number(argv[0]);
    const char *out_path = lube->str(argv[1], NULL);
    /* Fixed 16:9 widescreen shape (1440x810 window -> exact 1920x1080 1080p PNG frames) */
    double win_w = 1440.0;
    double win_h = 810.0;
    long out_px_w = (argc >= 3 && lube->kind(argv[2]) == LUBE_NUMBER) ? (long)lube->number(argv[2]) : 1920L;
    long out_px_h = (out_px_w * 9L) / 16L;
    if (!out_path || !out_path[0]) return lube->error(vm, "window_snapshot() expects an output PNG path");
    MacWin *mw = find_win(wid);
    if (!mw || !mw->open) return lube->boolean(0);

    void *pool = ar_push();
    /* Lock window content size to exact 1440x810 (16:9) before capturing so layout is 100% consistent, then restore */
    unsigned long smask = get_ulong(mw->win, "styleMask");
    CRect bounds = SEND(CRect(*)(id, SEL))(mw->webview, sel("bounds"));
    CSize orig_sz = bounds.size;
    int did_resize_for_snap = 0;
    if (!(smask & (1UL << 14)) && (fabs(bounds.size.w - win_w) > 0.5 || fabs(bounds.size.h - win_h) > 0.5)) {
        did_resize_for_snap = 1;
        CSize target_sz = {win_w, win_h};
        SEND(void (*)(id, SEL, CSize))(mw->win, sel("setContentSize:"), target_sz);
        id until0 = SEND(id(*)(id, SEL, double))(cls("NSDate"), sel("dateWithTimeIntervalSinceNow:"), 0.06);
        for (;;) {
            id ev = SEND(id(*)(id, SEL, unsigned long long, id, id, signed char))(
                g_app, sel("nextEventMatchingMask:untilDate:inMode:dequeue:"), ~0ULL,
                until0, *ns_default_loop_mode, 1);
            until0 = send_id(cls("NSDate"), "distantPast");
            if (!ev) break;
            send_obj(g_app, "sendEvent:", ev);
        }
        send_void(g_app, "updateWindows");
        bounds = SEND(CRect(*)(id, SEL))(mw->webview, sel("bounds"));
    }

    id scfg = send_id(send_id(cls("WKSnapshotConfiguration"), "alloc"), "init");
    CRect snap_rect = {{0, 0}, {win_w, win_h}};
    if (bounds.size.w > 10 && bounds.size.h > 10) snap_rect = bounds;
    SEND(void (*)(id, SEL, CRect))(scfg, sel("setRect:"), snap_rect);
    id num_w = SEND(id(*)(id, SEL, double))(cls("NSNumber"), sel("numberWithDouble:"), (double)out_px_w);
    if (num_w) send_obj(scfg, "setSnapshotWidth:", num_w);

    __block int done = 0;
    __block int saved = 0;
    id ns_out = ns_str(out_path);
    void (^handler)(id, id) = ^(id image, id err) {
        if (image && !err) {
            /* Resample/draw into an exact out_px_w x out_px_h RGBA NSBitmapImageRep so EVERY timelapse frame is identical */
            id target_rep = SEND(id(*)(id, SEL, unsigned char **, long, long, long, long, signed char, signed char, id, long, long))(
                send_id(cls("NSBitmapImageRep"), "alloc"),
                sel("initWithBitmapDataPlanes:pixelsWide:pixelsHigh:bitsPerSample:samplesPerPixel:hasAlpha:isPlanar:colorSpaceName:bytesPerRow:bitsPerPixel:"),
                NULL, out_px_w, out_px_h, 8L, 4L, 1, 0, ns_str("NSCalibratedRGBColorSpace"), 0L, 0L);
            if (target_rep) {
                CSize pt_sz = {(double)out_px_w, (double)out_px_h};
                SEND(void (*)(id, SEL, CSize))(target_rep, sel("setSize:"), pt_sz);
                send_void(cls("NSGraphicsContext"), "saveGraphicsState");
                id gctx = SEND(id(*)(id, SEL, id))(cls("NSGraphicsContext"), sel("graphicsContextWithBitmapImageRep:"), target_rep);
                if (gctx) {
                    send_obj(cls("NSGraphicsContext"), "setCurrentContext:", gctx);
                    /* NSImageInterpolationHigh = 3 */
                    SEND(void (*)(id, SEL, unsigned long))(gctx, sel("setImageInterpolation:"), 3UL);
                    CRect dst_r = {{0, 0}, {(double)out_px_w, (double)out_px_h}};
                    CRect zero_r = {{0, 0}, {0, 0}};
                    /* NSCompositingOperationCopy = 1 */
                    SEND(void (*)(id, SEL, CRect, CRect, unsigned long, double))(
                        image, sel("drawInRect:fromRect:operation:fraction:"), dst_r, zero_r, 1UL, 1.0);
                    send_void(gctx, "flushGraphics");
                }
                send_void(cls("NSGraphicsContext"), "restoreGraphicsState");

                id empty_dict = send_id(cls("NSDictionary"), "dictionary");
                id png = SEND(id(*)(id, SEL, unsigned long, id))(
                    target_rep, sel("representationUsingType:properties:"), 4UL, empty_dict);
                if (png) {
                    saved = SEND(signed char (*)(id, SEL, id, signed char))(
                                png, sel("writeToFile:atomically:"), ns_out, 1) != 0;
                }
            }
        }
        done = 1;
    };

    SEND(void (*)(id, SEL, id, void (^)(id, id)))(
        mw->webview, sel("takeSnapshotWithConfiguration:completionHandler:"), scfg, handler);

    /* Pump Cocoa run loop up to 2.5 seconds waiting for WebKit snapshot callback */
    double deadline = lube->now() + 2.5;
    while (!done && lube->now() < deadline) {
        id until = SEND(id(*)(id, SEL, double))(cls("NSDate"), sel("dateWithTimeIntervalSinceNow:"), 0.015);
        for (;;) {
            id ev = SEND(id(*)(id, SEL, unsigned long long, id, id, signed char))(
                g_app, sel("nextEventMatchingMask:untilDate:inMode:dequeue:"), ~0ULL,
                until, *ns_default_loop_mode, 1);
            until = send_id(cls("NSDate"), "distantPast");
            if (!ev) break;
            send_obj(g_app, "sendEvent:", ev);
        }
        send_void(g_app, "updateWindows");
    }
    if (did_resize_for_snap && orig_sz.w > 100 && orig_sz.h > 100) {
        SEND(void (*)(id, SEL, CSize))(mw->win, sel("setContentSize:"), orig_sz);
        adjust_traffic_lights(mw->win);
    }
    ar_pop(pool);
    return lube->boolean(saved);
#else
    (void)vm;
    (void)argc;
    (void)argv;
    return lube->boolean(0);
#endif
}

static LubeValue fn_menu_set(LubeVM *vm, int argc, const LubeValue *argv) {
#if defined(__APPLE__)
    (void)argc;
    if (lube->kind(argv[0]) != LUBE_LIST) return lube->error(vm, "menu_set() expects a List");
    if (!ensure_cocoa()) return lube->boolean(0);
    void *pool = ar_push();
    id menubar = send_id(send_id(cls("NSMenu"), "alloc"), "init");
    size_t n = lube->list_len(argv[0]);
    for (size_t i = 0; i < n; i++) {
        LubeValue m = lube->list_get(argv[0], i);
        if (lube->kind(m) != LUBE_OBJECT) continue;
        LubeValue tv, iv;
        const char *title = "";
        if (lube->object_get(vm, m, "title", &tv)) title = lube->str(tv, NULL);
        if (!title) title = "";
        if (!lube->object_get(vm, m, "items", &iv)) continue;

        id top_item = SEND(id(*)(id, SEL, id, SEL, id))(
            send_id(cls("NSMenuItem"), "alloc"),
            sel("initWithTitle:action:keyEquivalent:"), ns_str(title), NULL, ns_str(""));
        id sub = build_nsmenu(vm, title, iv);
        send_obj(top_item, "setSubmenu:", sub);
        send_obj(menubar, "addItem:", top_item);
        if (strcmp(title, "Window") == 0) {
            send_obj(g_app, "setWindowsMenu:", sub);
        } else if (strcmp(title, "Help") == 0) {
            send_obj(g_app, "setHelpMenu:", sub);
        }
    }
    send_obj(g_app, "setMainMenu:", menubar);
    ar_pop(pool);
    return lube->boolean(1);
#else
    (void)vm;
    (void)argc;
    (void)argv;
    return lube->boolean(0);
#endif
}

static LubeValue fn_clipboard_get(LubeVM *vm, int argc, const LubeValue *argv) {
    (void)argc;
    (void)argv;
#if defined(__APPLE__)
    if (!ensure_cocoa()) return lube->new_str(vm, "", 0);
    void *pool = ar_push();
    id pb = send_id(cls("NSPasteboard"), "generalPasteboard");
    id s = SEND(id(*)(id, SEL, id))(pb, sel("stringForType:"), ns_str("public.utf8-plain-text"));
    const char *u = utf8_of(s);
    LubeValue res = lube->new_str(vm, u, strlen(u));
    ar_pop(pool);
    return res;
#elif defined(_WIN32)
    LubeValue res = lube->new_str(vm, "", 0);
    if (!OpenClipboard(NULL)) return res;
    HANDLE h = GetClipboardData(CF_UNICODETEXT);
    if (h) {
        LPCWSTR ws = (LPCWSTR)GlobalLock(h);
        if (ws) {
            int nbytes = WideCharToMultiByte(CP_UTF8, 0, ws, -1, NULL, 0, NULL, NULL);
            if (nbytes > 1) {
                char *u8 = (char *)malloc((size_t)nbytes);
                if (u8) {
                    WideCharToMultiByte(CP_UTF8, 0, ws, -1, u8, nbytes, NULL, NULL);
                    lube->release(res);
                    res = lube->new_str(vm, u8, strlen(u8));
                    free(u8);
                }
            }
            GlobalUnlock(h);
        }
    }
    CloseClipboard();
    return res;
#else
    return lube->new_str(vm, "", 0);
#endif
}

static LubeValue fn_clipboard_set(LubeVM *vm, int argc, const LubeValue *argv) {
    (void)argc;
    size_t len = 0;
    const char *s = lube->str(argv[0], &len);
    if (!s) return lube->error(vm, "clipboard_set() expects a str");
#if defined(__APPLE__)
    if (!ensure_cocoa()) return lube->boolean(0);
    void *pool = ar_push();
    id pb = send_id(cls("NSPasteboard"), "generalPasteboard");
    send_void(pb, "clearContents");
    int ok = SEND(signed char (*)(id, SEL, id, id))(pb, sel("setString:forType:"), ns_str(s), ns_str("public.utf8-plain-text")) != 0;
    ar_pop(pool);
    return lube->boolean(ok);
#elif defined(_WIN32)
    int wlen = MultiByteToWideChar(CP_UTF8, 0, s, (int)len, NULL, 0);
    HGLOBAL hMem = GlobalAlloc(GMEM_MOVEABLE, (size_t)(wlen + 1) * sizeof(WCHAR));
    if (!hMem) return lube->boolean(0);
    LPWSTR wbuf = (LPWSTR)GlobalLock(hMem);
    if (!wbuf) {
        GlobalFree(hMem);
        return lube->boolean(0);
    }
    if (wlen > 0) MultiByteToWideChar(CP_UTF8, 0, s, (int)len, wbuf, wlen);
    wbuf[wlen] = L'\0';
    GlobalUnlock(hMem);
    if (!OpenClipboard(NULL)) {
        GlobalFree(hMem);
        return lube->boolean(0);
    }
    EmptyClipboard();
    if (!SetClipboardData(CF_UNICODETEXT, hMem)) {
        CloseClipboard();
        GlobalFree(hMem);
        return lube->boolean(0);
    }
    CloseClipboard();
    return lube->boolean(1);
#else
    (void)len;
    return lube->boolean(0);
#endif
}

static LubeValue fn_dialog_open(LubeVM *vm, int argc, const LubeValue *argv) {
    LubeValue out = lube->new_list(vm);
#if defined(__APPLE__)
    if (!ensure_cocoa()) return out;
    int choose_files = 1, choose_dirs = 0, multiple = 0;
    const char *title = "Open";
    const char *def_path = NULL;
    if (argc >= 1 && lube->kind(argv[0]) == LUBE_OBJECT) {
        LubeValue v;
        if (lube->object_get(vm, argv[0], "files", &v)) choose_files = lube->truthy(v);
        if (lube->object_get(vm, argv[0], "folders", &v)) choose_dirs = lube->truthy(v);
        if (lube->object_get(vm, argv[0], "multiple", &v)) multiple = lube->truthy(v);
        if (lube->object_get(vm, argv[0], "title", &v)) title = lube->str(v, NULL);
        if (lube->object_get(vm, argv[0], "defaultPath", &v)) def_path = lube->str(v, NULL);
    }
    void *pool = ar_push();
    SEND(void (*)(id, SEL, signed char))(g_app, sel("activateIgnoringOtherApps:"), 1);
    id panel = send_id(cls("NSOpenPanel"), "openPanel");
    if (title) send_obj(panel, "setTitle:", ns_str(title));
    send_obj(panel, "setPrompt:", ns_str((choose_dirs && !choose_files) ? "Open Folder" : "Open"));
    send_bool(panel, "setCanChooseFiles:", choose_files);
    send_bool(panel, "setCanChooseDirectories:", choose_dirs);
    send_bool(panel, "setAllowsMultipleSelection:", multiple);
    send_bool(panel, "setResolvesAliases:", 1);
    send_bool(panel, "setCanCreateDirectories:", 1);
    send_bool(panel, "setShowsHiddenFiles:", 1);
    if (def_path && def_path[0]) {
        id u = SEND(id(*)(id, SEL, id))(cls("NSURL"), sel("fileURLWithPath:"), ns_str(def_path));
        if (u) send_obj(panel, "setDirectoryURL:", u);
    }
    long resp = SEND(long (*)(id, SEL))(panel, sel("runModal"));
    if (resp == 1 /* NSModalResponseOK */) {
        id urls = send_id(panel, "URLs");
        unsigned long n = urls ? get_ulong(urls, "count") : 0;
        for (unsigned long i = 0; i < n; i++) {
            id u = SEND(id(*)(id, SEL, unsigned long))(urls, sel("objectAtIndex:"), i);
            id p = send_id(u, "path");
            const char *ps = utf8_of(p);
            if (ps && ps[0]) lube->list_push(out, lube->new_str(vm, ps, strlen(ps)));
        }
    }
    ar_pop(pool);
#else
    (void)argc;
    (void)argv;
#endif
    return out;
}

static LubeValue fn_dialog_save(LubeVM *vm, int argc, const LubeValue *argv) {
#if defined(__APPLE__)
    if (!ensure_cocoa()) return lube->new_str(vm, "", 0);
    const char *title = "Save As";
    const char *def_name = "untitled.txt";
    const char *def_path = NULL;
    if (argc >= 1 && lube->kind(argv[0]) == LUBE_OBJECT) {
        LubeValue v;
        if (lube->object_get(vm, argv[0], "title", &v)) title = lube->str(v, NULL);
        if (lube->object_get(vm, argv[0], "defaultName", &v)) def_name = lube->str(v, NULL);
        if (lube->object_get(vm, argv[0], "defaultPath", &v)) def_path = lube->str(v, NULL);
    }
    void *pool = ar_push();
    id panel = send_id(cls("NSSavePanel"), "savePanel");
    if (title) send_obj(panel, "setTitle:", ns_str(title));
    if (def_name) send_obj(panel, "setNameFieldStringValue:", ns_str(def_name));
    send_bool(panel, "setCanCreateDirectories:", 1);
    send_bool(panel, "setShowsHiddenFiles:", 1);
    if (def_path && def_path[0]) {
        id u = SEND(id(*)(id, SEL, id))(cls("NSURL"), sel("fileURLWithPath:"), ns_str(def_path));
        if (u) send_obj(panel, "setDirectoryURL:", u);
    }
    LubeValue res = lube->new_str(vm, "", 0);
    long resp = SEND(long (*)(id, SEL))(panel, sel("runModal"));
    if (resp == 1) {
        id u = send_id(panel, "URL");
        id p = u ? send_id(u, "path") : NULL;
        const char *ps = utf8_of(p);
        if (ps && ps[0]) {
            lube->release(res);
            res = lube->new_str(vm, ps, strlen(ps));
        }
    }
    ar_pop(pool);
    return res;
#else
    (void)argc;
    (void)argv;
    return lube->new_str(vm, "", 0);
#endif
}

/* =========================================================================
 * Plugin Entry Point
 * ========================================================================= */
static void enrich_macos_gui_path(void) {
#if defined(_WIN32)
    const char *cur = getenv("PATH");
    if (!cur) cur = "";
    const char *up = getenv("USERPROFILE");
    if (up && up[0]) {
        if (!getenv("HOME") || !getenv("HOME")[0]) {
            char hnorm[PATH_MAX];
            size_t i = 0;
            for (; up[i] && i + 1 < sizeof(hnorm); i++) {
                hnorm[i] = (up[i] == '\\') ? '/' : up[i];
            }
            hnorm[i] = '\0';
            setenv("HOME", hnorm, 0);
        }
    }
    char exe_raw[PATH_MAX];
    DWORD n = GetModuleFileNameA(NULL, exe_raw, (DWORD)sizeof(exe_raw));
    char exe_dir[PATH_MAX];
    exe_dir[0] = '\0';
    if (n > 0 && n < sizeof(exe_raw)) {
        exe_raw[n] = '\0';
        for (DWORD i = 0; i < n; i++) if (exe_raw[i] == '\\') exe_raw[i] = '/';
        char *slash = strrchr(exe_raw, '/');
        if (slash) {
            *slash = '\0';
            snprintf(exe_dir, sizeof(exe_dir), "%s", exe_raw);
            char check[PATH_MAX];
            snprintf(check, sizeof(check), "%s/ui/workbench.js", exe_dir);
            if (_access(check, 4) == 0) setenv("LCODE_BUNDLE_APP", exe_dir, 0);
        }
    }
    char extra[4096];
    if (up && up[0]) {
        snprintf(extra, sizeof(extra),
                 "%s%s%s\\.lcode\\bin;%s\\.lube\\bin;C:\\Program Files\\Lube;C:\\Program Files\\nodejs;%s",
                 exe_dir[0] ? exe_dir : "", exe_dir[0] ? ";" : "",
                 up, up, cur);
    } else {
        snprintf(extra, sizeof(extra),
                 "%s%sC:\\Program Files\\Lube;C:\\Program Files\\nodejs;%s",
                 exe_dir[0] ? exe_dir : "", exe_dir[0] ? ";" : "", cur);
    }
    setenv("PATH", extra, 1);
#else
    const char *cur = getenv("PATH");
    if (!cur) cur = "/usr/bin:/bin:/usr/sbin:/sbin";
    const char *home = getenv("HOME");
    char extra[2048];
    if (home && home[0]) {
        snprintf(extra, sizeof(extra),
                 "/opt/homebrew/bin:/opt/homebrew/sbin:/usr/local/bin:/usr/local/sbin:"
                 "%s/.local/bin:%s/.lube/bin:%s/.lcode/bin:%s/.volta/bin:%s/.bun/bin:%s/.cargo/bin:"
                 "/Applications/Lube Code.app/Contents/Resources/app/bin:%s",
                 home, home, home, home, home, home, cur);
    } else {
        snprintf(extra, sizeof(extra),
                 "/opt/homebrew/bin:/opt/homebrew/sbin:/usr/local/bin:/usr/local/sbin:"
                 "/Applications/Lube Code.app/Contents/Resources/app/bin:%s",
                 cur);
    }
    setenv("PATH", extra, 1);

#if defined(__APPLE__)
    char exe_raw[2048];
    uint32_t exe_sz = (uint32_t)sizeof(exe_raw);
    if (_NSGetExecutablePath(exe_raw, &exe_sz) == 0) {
        char exe_real[PATH_MAX];
        if (realpath(exe_raw, exe_real)) {
            char *slash = strrchr(exe_real, '/');
            if (slash) {
                *slash = '\0';
                char cand[PATH_MAX];
                char check[PATH_MAX];
                snprintf(cand, sizeof(cand), "%s/../Resources/app", exe_real);
                char cand_real[PATH_MAX];
                if (realpath(cand, cand_real)) {
                    snprintf(check, sizeof(check), "%s/ui/workbench.js", cand_real);
                    if (access(check, R_OK) == 0) setenv("LCODE_BUNDLE_APP", cand_real, 0);
                }
                snprintf(check, sizeof(check), "%s/ui/workbench.js", exe_real);
                if (access(check, R_OK) == 0) setenv("LCODE_BUNDLE_APP", exe_real, 0);
            }
        }
    }
#endif
#endif
}

LUBE_PLUGIN(lcode_os) {
    lube = api;
    if (api->version < 2) return -1;
    enrich_macos_gui_path();
    ev_lock = lube->lock_new();

    jnull_type = lube->type(plugin, "JsonNull", 1, NULL, jnull_describe);
    lube->function(plugin, "json_null", fn_json_null, 0, 0);
    lube->function(plugin, "json_parse", fn_json_parse, 1, 2);
    lube->function(plugin, "json_stringify", fn_json_stringify, 1, 2);

    lube->function(plugin, "ws_accept_key", fn_ws_accept_key, 1, 1);
    lube->function(plugin, "ws_encode", fn_ws_encode, 1, 2);
    lube->function(plugin, "ws_decode", fn_ws_decode, 1, 1);
    lube->function(plugin, "base64_encode", fn_base64_encode, 1, 1);

    pty_type = lube->type(plugin, "Pty", sizeof(PtyObj), pty_release, pty_describe);
    lube->function(plugin, "pty_spawn", fn_pty_spawn, 1, 6);
    lube->method(pty_type, "read", m_pty_read, 1, 2);
    lube->method(pty_type, "write", m_pty_write, 2, 2);
    lube->method(pty_type, "resize", m_pty_resize, 3, 3);
    lube->method(pty_type, "alive", m_pty_alive, 1, 1);
    lube->method(pty_type, "exit_code", m_pty_exit_code, 1, 1);
    lube->method(pty_type, "pid", m_pty_pid, 1, 1);
    lube->method(pty_type, "cwd", m_pty_cwd, 1, 1);
    lube->method(pty_type, "close", m_pty_close, 1, 1);

    lube->function(plugin, "mtime_ms", fn_mtime_ms, 1, 1);
    lube->function(plugin, "workspace_files", fn_workspace_files, 1, 2);
    lube->function(plugin, "workspace_search", fn_workspace_search, 2, 3);

    lube->function(plugin, "window_open", fn_window_open, 1, 4);
    lube->function(plugin, "window_pump", fn_window_pump, 0, 1);
    lube->function(plugin, "window_eval", fn_window_eval, 2, 2);
    lube->function(plugin, "window_set_title", fn_window_set_title, 2, 2);
    lube->function(plugin, "window_set_appearance", fn_window_set_appearance, 2, 5);
    lube->function(plugin, "window_action", fn_window_action, 2, 2);
    lube->function(plugin, "window_list", fn_window_list, 0, 0);
    lube->function(plugin, "window_count", fn_window_count, 0, 0);
    lube->function(plugin, "window_snapshot", fn_window_snapshot, 2, 3);
    lube->function(plugin, "menu_set", fn_menu_set, 1, 1);
    lube->function(plugin, "clipboard_get", fn_clipboard_get, 0, 0);
    lube->function(plugin, "clipboard_set", fn_clipboard_set, 1, 1);
    lube->function(plugin, "dialog_open", fn_dialog_open, 0, 1);
    lube->function(plugin, "dialog_save", fn_dialog_save, 0, 1);

    return LUBE_PLUGIN_API;
}
