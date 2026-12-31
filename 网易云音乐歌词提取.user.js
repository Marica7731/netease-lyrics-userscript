// ==UserScript==
// @name         网易云音乐歌词提取
// @namespace    https://github.com/
// @version      1.23
// @description  网易云音乐歌词提取、批量搜索和 ASS/SRT 导出，Uta-Net、AWA、UtaTen、JOYSOUND 和 Genius 歌曲页复制纯文本歌词
// @author       豆包和我 / Marica7731
// @homepageURL  https://github.com/Marica7731/netease-lyrics-userscript
// @source       https://github.com/Marica7731/netease-lyrics-userscript
// @updateURL    https://raw.githubusercontent.com/Marica7731/netease-lyrics-userscript/main/%E7%BD%91%E6%98%93%E4%BA%91%E9%9F%B3%E4%B9%90%E6%AD%8C%E8%AF%8D%E6%8F%90%E5%8F%96.user.js
// @downloadURL  https://raw.githubusercontent.com/Marica7731/netease-lyrics-userscript/main/%E7%BD%91%E6%98%93%E4%BA%91%E9%9F%B3%E4%B9%90%E6%AD%8C%E8%AF%8D%E6%8F%90%E5%8F%96.user.js
// @match        https://music.163.com/*
// @match        https://www.uta-net.com/song/*
// @match        https://www.uta-net.com/movie/*
// @match        https://s.awa.fm/*
// @match        https://utaten.com/lyric/*
// @match        https://www.joysound.com/web/*
// @match        https://genius.com/*
// @grant        GM_xmlhttpRequest
// @grant        GM_log
// @grant        GM_info
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_setClipboard
// @grant        GM_download
// @connect      music.163.com
// @run-at       document-end
// @noframes
// ==/UserScript==

(function() {
    'use strict';

    switch (location.hostname) {
        case 'www.uta-net.com':
            return initPlainTextCopy('uta-net-copy', () =>
                document.querySelector('#kashi_area, #kashi-box [itemprop="lyrics"] [itemprop="text"]'));
        case 's.awa.fm':
            return initPlainTextCopy('awa-lyrics-copy', findAwaLyrics, { dynamic: true });
        case 'www.joysound.com':
            return initPlainTextCopy('joysound-copy', findJoysoundLyrics, { dynamic: true });
        case 'genius.com':
            return initPlainTextCopy('genius-lyrics-copy', findGeniusLyrics, { dynamic: true, read: readGeniusLyrics });
        case 'utaten.com':
            return initPlainTextCopy('utaten-copy', () =>
                document.querySelector('.lyricBody .hiragana'), { read: area => readPlainLyrics(area, prepareUtaTen) });
    }

    function findAwaLyrics() {
        if (!/^\/track\/[^/]+\/?$/.test(location.pathname)) return null;
        // AWA 的样式类名会变，歌词正文是“歌詞”标题紧邻的段落。
        for (const heading of document.querySelectorAll('h2')) {
            if (!/^(?:歌詞|歌词|lyrics)$/i.test(heading.textContent.trim())) continue;
            const area = heading.nextElementSibling;
            if (area?.matches('p') && area.textContent.trim()) return area;
        }
        return null;
    }

    function prepareUtaTen(copy) {
        // .rb 是原文，.rt 是附加的假名读音。只处理副本，保留网页注音。
        copy.querySelectorAll('.rt').forEach(node => node.remove());
        if (!copy.querySelector('br')) return;
        // 每个 br 后还有源码换行。先清理排版缩进，再由公共逻辑展开 br。
        const walker = document.createTreeWalker(copy, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
            const node = walker.currentNode;
            node.data = node.data.replace(/[ \t]*\r?\n[ \t]*/g, '');
        }
    }

    function findJoysoundLyrics() {
        if (!/^\/web\/search\/song\/\d+\/?$/.test(location.pathname)) return null;
        // 折叠时全文仍在正文节点，外层还包含「歌詞」、打印和展开按钮。
        const area = document.querySelector('#lyrics .whitespace-pre-line > div:first-child');
        return area?.textContent.trim() ? area : null;
    }

    function findGeniusLyrics() {
        if (!/-lyrics\/?$/i.test(location.pathname)) return null;
        return document.querySelector('#lyrics-root [data-lyrics-container="true"]');
    }

    function readGeniusLyrics(area) {
        // 歌词块之间有推荐、广告和空占位。点击时重新取所有块，保留注释链接中的原文。
        const root = area.closest('#lyrics-root');
        const blocks = root.querySelectorAll('[data-lyrics-container="true"]');
        const parts = [];
        for (const block of blocks) {
            if (block.closest('[hidden],[aria-hidden="true"]')) continue;
            const text = readPlainLyrics(block, copy => {
                copy.querySelectorAll('[class*="LyricsHeader__"], h2, [role="tooltip"], aside, iframe, svg')
                    .forEach(node => node.remove());
            });
            if (text.trim()) parts.push(text);
        }
        return cleanGeniusText(parts.join('\n\n'));
    }

    function cleanGeniusText(text) {
        // 只去掉页首重复题注和独立的常见段落标记，保留其他方括号内容。
        return text.replace(/^\[[^\n]*「[^」]+」歌詞\][ \t]*\n*/u, '')
            .replace(/^[ \t]*\[(?:(?:pre|post)[ -]?)?(?:chorus|verse|refrain|bridge|intro|outro|interlude|instrumental|hook)(?:\s+\d+)?(?:\s*:[^\]\n]+)?\][ \t]*$/gim, '')
            .replace(/\n{3,}/g, '\n\n').replace(/^\n+|\n+$/g, '');
    }

    function plainSongInfo() {
        const clean = text => (text || '').replace(/\s+/g, ' ').trim();
        const names = nodes => [...new Set([...nodes].map(n => clean(n.textContent))
            .filter(name => name && !/^(?:未知(?:歌手)?|不明|unknown(?: artist)?|[-ー—]+)$/i.test(name)))].join('、');
        if (location.hostname === 'genius.com') {
            const heading = document.querySelector('h1[class*="SongHeader"]') || document.querySelector('h1:not(footer h1)');
            const header = heading?.parentElement;
            const credit = header?.querySelector('[class*="__CreditList"]') || header;
            return {
                title: clean(heading?.textContent),
                artist: names(credit?.querySelectorAll('a[href*="/artists/"]') || [])
            };
        }
        if (location.hostname === 'utaten.com') {
            const heading = document.querySelector('.newLyricTitle__main')?.cloneNode(true);
            heading?.querySelectorAll('.newLyricTitle_afterTxt, rt, rp').forEach(n => n.remove());
            return {
                title: clean(heading?.textContent),
                artist: names(document.querySelectorAll('.newLyricWork__name h3, .newLyricWork__name > a'))
            };
        }
        if (location.hostname === 'www.uta-net.com') {
            const heading = document.querySelector('.kashi-title, #kashi-box [itemprop="name"], h2[itemprop="name"]');
            const artists = document.querySelectorAll('a[itemprop="byArtist"], [itemprop="recordedAs"] a[href^="/artist/"]');
            return { title: clean(heading?.textContent), artist: names(artists) };
        }
        // JOYSOUND 和 AWA 的歌手链接在标题附近，避免取到推荐列表里的其他歌手。
        const joy = location.hostname === 'www.joysound.com';
        const heading = document.querySelector('main h1') || document.querySelector('h1');
        const title = clean(heading?.textContent);
        let artist = '';
        let block = heading;
        for (let level = 0; level < 3 && block?.parentElement; level++) {
            block = block.parentElement;
            if (block.matches('main, body') || block.querySelector('#lyrics, h2')) break;
            artist = names(block.querySelectorAll(joy ? 'a[href*="/web/search/artist/"]' : 'a[href*="/artist/"]'));
            if (artist) break;
        }
        return { title, artist };
    }

    function plainSongText(title, artist, lyrics) {
        const name = title.trim();
        if (!name) return '';
        const lines = ['歌名：' + name];
        if (artist?.trim()) lines.push('歌手：' + artist.trim());
        return [...lines, '', lyrics].join('\n');
    }

    function readPlainLyrics(area, prepare) {
        // 在副本上展开换行，保留段落空行和日文全角空格。
        const copy = area.cloneNode(true);
        prepare?.(copy);
        copy.querySelectorAll('script,style,noscript,rt,rp,button,[hidden],[aria-hidden="true"]').forEach(node => node.remove());
        copy.querySelectorAll('br').forEach(br => br.replaceWith('\n'));
        copy.querySelectorAll('p,div').forEach(block => block.append('\n'));
        return copy.textContent.replace(/\r\n?/g, '\n').replace(/^\n+|\n+$/g, '');
    }

    function initPlainTextCopy(buttonId, findArea, { dynamic = false, read = readPlainLyrics } = {}) {
        let lastTrack, lastArea, lastText;
        function currentArea() {
            const area = findArea();
            if (!dynamic || !area) return area;
            // 路由已切换、旧段落还未替换时，不把上一首复制到剪贴板。
            if (lastTrack !== location.pathname && area === lastArea && area.textContent === lastText) return null;
            lastTrack = location.pathname;
            lastArea = area;
            lastText = area.textContent;
            return area;
        }
        const mount = () => {
            const area = currentArea();
            const existing = document.getElementById(buttonId);
            if (!area) {
                existing?.remove();
                return false;
            }
            if (existing?.dataset.track === location.pathname) return true;
            existing?.remove();
            const button = document.createElement('button');
            button.id = buttonId;
            button.dataset.track = location.pathname;
            button.type = 'button';
            button.textContent = '复制';
            button.title = '复制歌名、歌手和歌词正文';
            button.style.cssText = 'position:fixed;right:20px;top:72px;z-index:9999998;padding:9px 18px;border:0;border-radius:6px;background:#1677ff;color:white;font:14px sans-serif;cursor:pointer;box-shadow:0 2px 8px #0002;';
            let timer;
            function notify(message) {
                clearTimeout(timer);
                button.textContent = message;
                timer = setTimeout(() => { button.textContent = '复制'; }, 2000);
            }
            button.onclick = async () => {
                const area = currentArea();
                const lyrics = area && read(area);
                if (!lyrics?.trim()) return notify('未找到歌词');
                const info = plainSongInfo();
                const title = info.title || window.prompt('页面未识别出歌名，请填写歌名后复制', '');
                const text = plainSongText(title || '', info.artist, lyrics);
                if (!text) return notify('缺少歌名，未复制');
                try {
                    notify('复制中…');
                    await batchWriteClipboard(text);
                    notify('已复制');
                } catch {
                    const manual = document.createElement('textarea');
                    manual.readOnly = true;
                    manual.value = text;
                    manual.style.cssText = 'position:fixed;right:20px;top:120px;width:min(420px,88vw);height:45vh;z-index:9999999;background:white;color:#222;padding:12px;';
                    document.body.appendChild(manual);
                    manual.focus();
                    manual.select();
                    manual.onblur = () => manual.remove();
                    notify('已选中，请手动复制');
                }
            };
            document.body.appendChild(button);
            return true;
        };
        if (dynamic) {
            // 站内切歌可能不刷新文档，歌词会随路由异步替换。
            mount();
            const observer = new MutationObserver(mount);
            observer.observe(document.body, { childList: true, subtree: true, characterData: true });
            window.addEventListener('popstate', mount);
        } else if (!mount()) {
            const observer = new MutationObserver(() => { if (mount()) observer.disconnect(); });
            observer.observe(document.body, { childList: true, subtree: true });
            setTimeout(() => observer.disconnect(), 15000);
        }
    }

    // ====================== 全局常量与配置（集中管理）======================
    const CONSTS = {
        STORAGE_KEYS: {
            PRESETS: 'lyric_presets_v2',
            CURRENT_PRESET: 'lyric_current_preset_v2',
            EFFECTS: 'lyric_effects_v3',
            CURRENT_EFFECT: 'lyric_current_effect_v3',
            TIME_ADJUST: 'lyric_time_adjust_v1'
        },
        UI_STYLES: {
            TOAST: `
                position: fixed; bottom: 20px; right: 20px; padding: 12px 20px;
                border-radius: 8px; color: white; font-size: 14px;
                font-family: "Microsoft Yahei", sans-serif; z-index: 99999999;
                opacity: 0; transform: translateY(20px); transition: all 0.3s ease;
                box-shadow: 0 4px 12px rgba(0,0,0,0.15);
            `,
            CONTAINER: `
                position: fixed; top: 50px; right: 20px; width: 980px; max-height: 85vh;
                overflow-y: auto; background: white; border: 1px solid #eee; border-radius: 8px;
                padding: 15px; z-index: 9999999; box-shadow: 0 4px 20px rgba(0,0,0,0.3);
                font-family: "Microsoft Yahei", sans-serif;
            `,
            BTN_BASE: 'padding: 8px 15px; border: none; border-radius: 4px; cursor: pointer; font-size: 13px; color: white; transition: all 0.2s;'
        },
        COLORS: {
            COMMON: {
                "Figaro (#D1B96D)": "&H00D1B96D",
                "なれたん (#C981FC)": "&H00C981FC",
                "纯白 (#FFFFFF)": "&H00FFFFFF",
                "纯黑 (#000000)": "&H00000000",
                "红色 (#FF0000)": "&H00FF0000",
                "蓝色 (#0000FF)": "&H000000FF"
            },
            EXTENDED: {
                "深灰色 (#404040)": "&H00404040",
                "灰色 (#808080)": "&H00808080",
                "银色 (#C0C0C0)": "&H00C0C0C0",
                "浅灰色 (#D3D3D3)": "&H00D3D3D3",
                "玫瑰褐 (#BC8F8F)": "&H00BC8F8F",
                "珊瑚红 (#F08080)": "&H00F08080",
                "橙色 (#FF6600)": "&H00FF6600",
                "黄色 (#FFFF00)": "&H00FFFF00",
                "绿色 (#008000)": "&H00008000",
                "青色 (#00FFFF)": "&H0000FFFF",
                "紫色 (#800080)": "&H00800080",
                "洋红 (#FF00FF)": "&H00FF00FF",
                "粉色 (#FFC0CB)": "&H00FFC0CB",
                "金色 (#FFD700)": "&H00FFD700",
                "棕色 (#A52A2A)": "&H00A52A2A"
            }
        },
        OPTIONS: {
            OUTLINE_SIZES: [0, 0.5, 1, 2, 3, 4, 5],
            FONT_SIZES: [40, 48, 54, 60, 66, 72, 80, 88, 96],
            ALIGNMENTS: [
                { val: 1, text: "左下" }, { val: 2, text: "中下" }, { val: 3, text: "右下" },
                { val: 4, text: "左中" }, { val: 5, text: "居中" }, { val: 6, text: "右中" },
                { val: 7, text: "左上" }, { val: 8, text: "中上" }, { val: 9, text: "右上" }
            ]
        },
        DEFAULT_PRESETS: {
            "Figaro": {
                japanese: { name: "日文-左上", fontSize: 60, outlineColor: "&H00D1B96D", outlineSize: 2, shadowSize: 2, align: 7, marginV: 0, marginL: 10, marginR: 10, bold: 0, italic: 0, underline: 0, strikeout: 0, spacing: 0, angle: 0 },
                chinese: { name: "中文-底部", fontSize: 70, outlineColor: "&H00D1B96D", outlineSize: 2, shadowSize: 2, align: 2, marginV: 15, marginL: 10, marginR: 10, bold: 0, italic: 0, underline: 0, strikeout: 0, spacing: 0, angle: 0 },
                bilingual: { name: "双语-换行", fontSize: 66, outlineColor: "&H00D1B96D", outlineSize: 2, shadowSize: 2, align: 2, marginV: 33, marginL: 10, marginR: 10, bold: 0, italic: 0, underline: 0, strikeout: 0, spacing: 0, angle: 0 }
            },
            "なれたん": {
                japanese: { name: "日文-左上", fontSize: 60, outlineColor: "&H00C981FC", outlineSize: 2, shadowSize: 2, align: 7, marginV: 90, marginL: 10, marginR: 10, bold: 0, italic: 0, underline: 0, strikeout: 0, spacing: 0, angle: 0 },
                chinese: { name: "中文-底部", fontSize: 60, outlineColor: "&H00C981FC", outlineSize: 2, shadowSize: 2, align: 2, marginV: 90, marginL: 10, marginR: 10, bold: 0, italic: 0, underline: 0, strikeout: 0, spacing: 0, angle: 0 },
                bilingual: { name: "双语-换行", fontSize: 60, outlineColor: "&H00C981FC", outlineSize: 2, shadowSize: 2, align: 2, marginV: 90, marginL: 10, marginR: 10, bold: 0, italic: 0, underline: 0, strikeout: 0, spacing: 0, angle: 0 }
            },
            "经典黑边": {
                japanese: { name: "日文-左上", fontSize: 50, outlineColor: "&H00000000", outlineSize: 3, shadowSize: 0, align: 7, marginV: 20, marginL: 10, marginR: 10, bold: 0, italic: 0, underline: 0, strikeout: 0, spacing: 0, angle: 0 },
                chinese: { name: "中文-底部", fontSize: 50, outlineColor: "&H00000000", outlineSize: 3, shadowSize: 0, align: 2, marginV: 20, marginL: 10, marginR: 10, bold: 0, italic: 0, underline: 0, strikeout: 0, spacing: 0, angle: 0 },
                bilingual: { name: "双语-换行", fontSize: 50, outlineColor: "&H00000000", outlineSize: 3, shadowSize: 0, align: 2, marginV: 20, marginL: 10, marginR: 10, bold: 0, italic: 0, underline: 0, strikeout: 0, spacing: 0, angle: 0 }
            },
            "来-ray": {
                japanese: { name: "日文-左上", fontSize: 50, outlineColor: "&H0000008A", outlineSize: 3, shadowSize: 0, align: 7, marginV: 55, marginL: 40, marginR: 33, bold: 0, italic: 0, underline: 0, strikeout: 0, spacing: 0, angle: 0 },
                chinese: { name: "中文-底部", fontSize: 60, outlineColor: "&H0000008A", outlineSize: 3, shadowSize: 0, align: 2, marginV: 10, marginL: 10, marginR: 20, bold: 0, italic: 0, underline: 0, strikeout: 0, spacing: 0, angle: 0 },
                bilingual: { name: "双语-换行", fontSize: 50, outlineColor: "&H00000000", outlineSize: 3, shadowSize: 0, align: 2, marginV: 10, marginL: 10, marginR: 20, bold: 0, italic: 0, underline: 0, strikeout: 0, spacing: 0, angle: 0 }
            }
        },
        DEFAULT_EFFECTS: {
            "无特效": { type: "none", params: {} },
            "✨ 渐显渐隐": { type: "fade", params: { fadeIn: 200, fadeOut: 200 } },
            "🌫️ 模糊变清晰": { type: "blur", params: { blurTime: 400, blurAmount: 3 } },
            "💡 字体发光": { type: "glow", params: { bord: 0.5, color: "&H00FFFFFF", blur: 3, be: 1 } },
            "🎤 K轴字幕": { type: "karaoke", params: {} },
            "✏️ 自定义代码": { type: "custom", params: { code: "" } }
        },
        DEFAULT_TIME_ADJUST: {
            overallOffset: 0, startOffset: 0, endExtraOffset: 0, fixedDuration: 0
        },
        ASS_HEADER: `[Script Info]
Title: 网易云音乐歌词
ScriptType: v4.00+
WrapStyle: 0
ScaledBorderAndShadow: yes
YCbCr Matrix: TV.601

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
`
    };

    // ====================== 工具函数（通用复用）======================
    const Utils = {
        // DOM就绪检测
        waitForDOMReady: function(callback) {
            if (document.readyState === 'complete' || document.readyState === 'interactive') {
                callback();
            } else {
                document.addEventListener('DOMContentLoaded', callback);
            }
        },

        // Toast提示
        showToast: function(message, type = 'success') {
            const oldToast = document.getElementById('lyric-toast');
            if (oldToast) oldToast.remove();

            const toast = document.createElement('div');
            toast.id = 'lyric-toast';
            toast.style.cssText = CONSTS.UI_STYLES.TOAST;

            const bgMap = {
                success: 'linear-gradient(135deg, #52c41a 0%, #73d13d 100%)',
                error: 'linear-gradient(135deg, #ff4d4f 0%, #ff7875 100%)',
                info: 'linear-gradient(135deg, #1890ff 0%, #40a9ff 100%)'
            };
            toast.style.background = bgMap[type] || bgMap.success;
            toast.textContent = message;
            document.body.appendChild(toast);

            setTimeout(() => {
                toast.style.opacity = '1';
                toast.style.transform = 'translateY(0)';
            }, 10);

            setTimeout(() => {
                toast.style.opacity = '0';
                toast.style.transform = 'translateY(20px)';
                setTimeout(() => toast.remove(), 300);
            }, 3000);
        },

        // 存储操作封装
        storage: {
            get: function(key, defaultValue = {}) {
                try {
                    const saved = GM_getValue(key, '{}');
                    return { ...defaultValue, ...JSON.parse(saved) };
                } catch (e) {
                    return { ...defaultValue };
                }
            },
            set: function(key, data) {
                GM_setValue(key, JSON.stringify(data));
            }
        },

        // 时间格式转换工具
        time: {
            normalize: function(timeStr) {
                // 修复时间格式处理，支持更多格式
                if (!timeStr) return '';

                // 统一分隔符
                timeStr = timeStr.replace(/\./g, ':').replace(/,/g, ':');

                if (timeStr.includes(':')) {
                    const parts = timeStr.split(':');
                    let minutes = 0, seconds = 0, ms = 0;

                    if (parts.length === 3) {
                        minutes = parseInt(parts[0], 10) || 0;
                        seconds = parseInt(parts[1], 10) || 0;
                        ms = parseInt(parts[2], 10) || 0;
                    } else if (parts.length === 2) {
                        minutes = parseInt(parts[0], 10) || 0;
                        seconds = parseInt(parts[1], 10) || 0;
                    } else {
                        return timeStr;
                    }

                    // 标准化格式
                    ms = ms.toString().padEnd(3, '0').slice(0, 3);
                    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${ms}`;
                }
                return timeStr;
            },

            toMs: function(timeStr) {
                const normalized = this.normalize(timeStr);
                if (!normalized) return 0;

                const [minSec, ms] = normalized.split('.');
                const [minutes, seconds] = minSec.split(':').map(Number);
                return minutes * 60 * 1000 + seconds * 1000 + (parseInt(ms, 10) || 0);
            },

            assToMs: function(assTimeStr) {
                if (!assTimeStr) return 0;

                const parts = assTimeStr.split(':');
                let hours = 0, minutes = 0, seconds = 0, ms = 0;

                if (parts.length === 3) {
                    hours = parseInt(parts[0]) || 0;
                    minutes = parseInt(parts[1]) || 0;
                    const secMs = parts[2].split('.');
                    seconds = parseInt(secMs[0]) || 0;
                    ms = parseInt(secMs[1] || '0') * 10;
                } else if (parts.length === 2) {
                    minutes = parseInt(parts[0]) || 0;
                    const secMs = parts[1].split('.');
                    seconds = parseInt(secMs[0]) || 0;
                    ms = parseInt(secMs[1] || '0') * 10;
                }

                return hours * 3600 * 1000 + minutes * 60 * 1000 + seconds * 1000 + ms;
            },

            msToTime: function(totalMs) {
                const minutes = Math.floor(totalMs / (60 * 1000));
                const remainingMs = totalMs % (60 * 1000);
                const seconds = Math.floor(remainingMs / 1000);
                const ms = remainingMs % 1000;
                return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
            },

            toASSFormat: function(timeStr) {
                const normalized = this.normalize(timeStr);
                if (!normalized) return '0:00:00.00';

                const [minSec, ms] = normalized.split('.');
                const [minutes, seconds] = minSec.split(':').map(Number);
                const hours = Math.floor(minutes / 60);
                const remainingMinutes = minutes % 60;
                const msTwoDigits = (ms || '000').padEnd(3, '0').slice(0, 2);
                return `${hours}:${String(remainingMinutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${msTwoDigits}`;
            },

            toSRTFormat: function(timeStr) {
                const normalized = this.normalize(timeStr);
                if (!normalized) return '00:00:00,000';

                const [minSec, ms] = normalized.split('.');
                const [m, s] = minSec.split(':').map(Number);
                const h = Math.floor(m / 60);
                return `${String(h).padStart(2,'0')}:${String(m%60).padStart(2,'0')}:${String(s).padStart(2,'0')},${(ms || '000').padEnd(3,'0')}`;
            }
        },

        // 复制到剪贴板
        copyToClipboard: function(text, typeName, ext = ".ass") {
            const msg = ext === ".ass" ? `（保存为 ${ext} 后缀即可使用）` : "";
            if (navigator.clipboard && window.isSecureContext) {
                navigator.clipboard.writeText(text).then(() => {
                    Utils.showToast(`复制成功！已将${typeName}复制到剪贴板${msg}`, 'success');
                }).catch(() => this.fallbackCopy(text, typeName));
            } else {
                this.fallbackCopy(text, typeName);
            }
        },

        fallbackCopy: function(text, typeName) {
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.style.cssText = 'position:fixed;top:0;left:0;width:2em;height:2em;padding:0;border:none;outline:none;background:transparent;';
            document.body.appendChild(ta);
            ta.focus();
            ta.select();

            try {
                if (document.execCommand('copy')) {
                    Utils.showToast(`复制成功！已将${typeName}复制到剪贴板`, 'success');
                } else {
                    Utils.showToast('复制失败！', 'error');
                }
            } catch (e) {
                Utils.showToast(`复制失败：${e.message}`, 'error');
            } finally {
                document.body.removeChild(ta);
            }
        }
    };

    // ====================== 核心业务逻辑 ======================
    let state = {
        isProcessing: false,
        lyricData: { origin: {}, trans: {}, times: [] },
        currentSongId: null,
        songTitle: '',
        presets: {},
        currentPresetName: '',
        currentStyles: {},
        effects: {},
        currentEffectName: '',
        currentEffectConfig: {},
        timeAdjust: {}
    };

    // 初始化数据
    function initData() {
        // 加载预设
        state.presets = Utils.storage.get(CONSTS.STORAGE_KEYS.PRESETS, CONSTS.DEFAULT_PRESETS);
        state.currentPresetName = GM_getValue(CONSTS.STORAGE_KEYS.CURRENT_PRESET, Object.keys(CONSTS.DEFAULT_PRESETS)[0]);
        if (!state.presets[state.currentPresetName]) {
            state.currentPresetName = Object.keys(CONSTS.DEFAULT_PRESETS)[0];
        }
        state.currentStyles = state.presets[state.currentPresetName];

        // 加载特效
        state.effects = Utils.storage.get(CONSTS.STORAGE_KEYS.EFFECTS, CONSTS.DEFAULT_EFFECTS);
        state.currentEffectName = GM_getValue(CONSTS.STORAGE_KEYS.CURRENT_EFFECT, '无特效');
        if (!state.effects[state.currentEffectName]) {
            state.currentEffectName = '无特效';
        }
        state.currentEffectConfig = state.effects[state.currentEffectName];

        // 加载时间调整
        state.timeAdjust = Utils.storage.get(CONSTS.STORAGE_KEYS.TIME_ADJUST, CONSTS.DEFAULT_TIME_ADJUST);
    }

    // ASS样式生成
    function buildStyleLine(style) {
        return `Style: ${style.name},思源黑体 CN Normal,${style.fontSize},&H00FFFFFF,&H000000FF,${style.outlineColor},&H00000005,${style.bold},${style.italic},${style.underline},${style.strikeout},100,100,${style.spacing},${style.angle},1,${style.outlineSize},${style.shadowSize},${style.align},${style.marginL},${style.marginR},${style.marginV},1`;
    }

    function getAllASSStyles() {
        return `${buildStyleLine(state.currentStyles.japanese)}\n${buildStyleLine(state.currentStyles.chinese)}\n${buildStyleLine(state.currentStyles.bilingual)}`;
    }

    // 特效标签生成
    function buildEffectTag(startTimeMs = 0) {
        const cfg = state.currentEffectConfig;
        if (cfg.type === "fade") return `{\\fad(${cfg.params.fadeIn || 200},${cfg.params.fadeOut || 200})}`;
        if (cfg.type === "blur") return `{\\blur${cfg.params.blurAmount || 3}\\t(0,${cfg.params.blurTime || 400},\\blur0)}`;
        if (cfg.type === "glow") return `{\\bord${cfg.params.bord || 0.5}\\3c${cfg.params.color || "&H00FFFFFF"}\\blur${cfg.params.blur || 3}\\be${cfg.params.be || 1}}`;
        if (cfg.type === "custom") return cfg.params.code || "";
        return "";
    }

    // K轴歌词生成
    function buildKaraokeText(text, startMs, durationMs) {
        if (!text || text.length === 0) return "";

        durationMs = Number(durationMs) || 0;
        if (durationMs <= 0) durationMs = text.length * 100;

        const avgDurationPerChar = Math.max(100, durationMs / text.length);
        const kdur = Math.max(10, Math.round(avgDurationPerChar / 10));

        let result = "";
        for (let i = 0; i < text.length; i++) {
            result += `{\\kf${kdur}}${text[i]}`;
        }
        return result;
    }

    // 获取歌词对（带时间调整）
    function getTimedLyricPair(i) {
        const currentTime = state.lyricData.times[i];
        const nextTime = state.lyricData.times[i + 1] || null;

        let rawStartTime = applyTimeAdjustments(currentTime, true);
        let rawEndTime;

        if (state.timeAdjust.fixedDuration > 0) {
            rawEndTime = Utils.time.msToTime(Utils.time.toMs(rawStartTime) + state.timeAdjust.fixedDuration);
        } else {
            const baseEndTime = nextTime ? nextTime : Utils.time.msToTime(Utils.time.toMs(Utils.time.normalize(currentTime)) + 8000);
            rawEndTime = applyTimeAdjustments(baseEndTime, false);
        }

        return {
            start: Utils.time.toASSFormat(rawStartTime),
            end: Utils.time.toASSFormat(rawEndTime),
            startMs: Utils.time.toMs(rawStartTime),
            jp: state.lyricData.origin[currentTime] || '',
            cn: state.lyricData.trans[currentTime] || ''
        };
    }

    // 应用时间调整
    function applyTimeAdjustments(timeStr, isStart = true) {
        let totalMs = Utils.time.toMs(timeStr);
        totalMs += state.timeAdjust.overallOffset;
        if (isStart) totalMs += state.timeAdjust.startOffset;
        else totalMs += state.timeAdjust.endExtraOffset;
        return Utils.time.msToTime(totalMs);
    }

    // ====================== 歌词生成核心函数 ======================
    // 双语ASS（日文在上）
    function generateASS_BilingualN() {
        if (state.lyricData.times.length === 0) return '';
        const s = state.currentStyles.bilingual;
        let assLines = '';

        for (let i = 0; i < state.lyricData.times.length; i++) {
            const t = getTimedLyricPair(i);
            let text = '';

            if (state.currentEffectConfig.type === "karaoke") {
                const endMs = Utils.time.assToMs(t.end);
                const durationMs = endMs - t.startMs;

                if (t.jp && t.cn) text = `${buildKaraokeText(t.jp, t.startMs, durationMs)}\\N${t.cn}`;
                else if (t.jp) text = buildKaraokeText(t.jp, t.startMs, durationMs);
                else if (t.cn) text = buildKaraokeText(t.cn, t.startMs, durationMs);
            } else {
                const tag = buildEffectTag(t.startMs);
                if (t.jp && t.cn) text = `${tag}${t.jp}\\N${t.cn}`;
                else if (t.jp) text = `${tag}${t.jp}`;
                else if (t.cn) text = `${tag}${t.cn}`;
            }

            if (!text) continue;
            assLines += `Dialogue: 0,${t.start},${t.end},${s.name},,0,0,0,,${text}\n`;
        }

        return getASSHeader() + getAllASSStyles() + `\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n` + assLines;
    }

    // 双语ASS（中文在上）
    function generateASS_BilingualCN_JP() {
        if (state.lyricData.times.length === 0) return '';
        const s = state.currentStyles.bilingual;
        let assLines = '';

        for (let i = 0; i < state.lyricData.times.length; i++) {
            const t = getTimedLyricPair(i);
            let text = '';

            if (state.currentEffectConfig.type === "karaoke") {
                const endMs = Utils.time.assToMs(t.end);
                const durationMs = endMs - t.startMs;

                if (t.cn && t.jp) text = `${buildKaraokeText(t.cn, t.startMs, durationMs)}\\N${buildKaraokeText(t.jp, t.startMs, durationMs)}`;
                else if (t.cn) text = buildKaraokeText(t.cn, t.startMs, durationMs);
                else if (t.jp) text = buildKaraokeText(t.jp, t.startMs, durationMs);
            } else {
                const tag = buildEffectTag(t.startMs);
                if (t.cn && t.jp) text = `${tag}${t.cn}\\N${t.jp}`;
                else if (t.cn) text = `${tag}${t.cn}`;
                else if (t.jp) text = `${tag}${t.jp}`;
            }

            if (!text) continue;
            assLines += `Dialogue: 0,${t.start},${t.end},${s.name},,0,0,0,,${text}\n`;
        }

        return getASSHeader() + getAllASSStyles() + `\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n` + assLines;
    }

    // 分离样式ASS
    function generateASS_SplitTwoStyle() {
        if (state.lyricData.times.length === 0) return '';
        const jp = state.currentStyles.japanese;
        const cn = state.currentStyles.chinese;
        let assLines = '';

        for (let i = 0; i < state.lyricData.times.length; i++) {
            const t = getTimedLyricPair(i);

            if (t.jp) {
                const endMs = Utils.time.assToMs(t.end);
                const durationMs = endMs - t.startMs;

                let jpText = state.currentEffectConfig.type === "karaoke"
                    ? buildKaraokeText(t.jp, t.startMs, durationMs)
                    : buildEffectTag(t.startMs) + t.jp;
                assLines += `Dialogue: 0,${t.start},${t.end},${jp.name},,0,0,0,,${jpText}\n`;
            }

            if (t.cn) {
                const endMs = Utils.time.assToMs(t.end);
                const durationMs = endMs - t.startMs;

                let cnText = state.currentEffectConfig.type === "karaoke"
                    ? buildKaraokeText(t.cn, t.startMs, durationMs)
                    : buildEffectTag(t.startMs) + t.cn;
                assLines += `Dialogue: 0,${t.start},${t.end},${cn.name},,0,0,0,,${cnText}\n`;
            }
        }

        const header = getASSHeader().replace('TV.601', 'TV.709') + `PlayResX: 1920\nPlayResY: 1080\n`;
        return header + getAllASSStyles() + `\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n` + assLines;
    }

    // SRT生成
    function generateSRT() {
        if (state.lyricData.times.length === 0) return '';
        let srt = '';
        let idx = 1;

        for (let i = 0; i < state.lyricData.times.length; i++) {
            const ct = state.lyricData.times[i];
            const nt = state.lyricData.times[i+1] || null;

            let rawStart = applyTimeAdjustments(ct, true);
            let rawEnd;

            if (state.timeAdjust.fixedDuration > 0) {
                rawEnd = Utils.time.msToTime(Utils.time.toMs(rawStart) + state.timeAdjust.fixedDuration);
            } else {
                rawEnd = applyTimeAdjustments(nt ? nt : Utils.time.msToTime(Utils.time.toMs(Utils.time.normalize(ct)) + 8000), false);
            }

            const jp = state.lyricData.origin[ct] || '';
            const cn = state.lyricData.trans[ct] || '';
            let text = jp && cn ? `${jp}\n${cn}` : (jp || cn);

            if (!text) continue;
            srt += `${idx}\n${Utils.time.toSRTFormat(rawStart)} --> ${Utils.time.toSRTFormat(rawEnd)}\n${text}\n\n`;
            idx++;
        }

        return srt;
    }

    // ====================== 复制功能封装 ======================
    const CopyHandlers = {
        singleType: function(type) {
            if (state.lyricData.times.length === 0) return Utils.showToast('暂无歌词数据！', 'error');
            let text = '';

            if (type === 'jp') {
                text = state.lyricData.times.map(t => state.lyricData.origin[t] || '').filter(l => l.trim()).join('\n');
            } else if (type === 'cn') {
                text = state.lyricData.times.map(t => state.lyricData.trans[t] || '').filter(l => l.trim()).join('\n');
            } else if (type === 'both') {
                text = state.lyricData.times.map(t => `${state.lyricData.origin[t] || ''}\t${state.lyricData.trans[t] || ''}`).filter(l => l.trim() !== '\t').join('\n');
            }

            const tip = type === 'jp' ? '日文歌词' : type === 'cn' ? '中文歌词' : '日文+中文对照歌词';
            Utils.copyToClipboard(text, tip, '.txt');
        },

        assJapaneseOnly: function() {
            if (state.lyricData.times.length === 0) return Utils.showToast('暂无歌词数据！', 'error');
            const c = generateASS_SplitTwoStyle().replace(/Dialogue: 0,[^,]+,[^,]+,中文[^\n]*\n?/g, '');
            if(!c) return Utils.showToast('生成失败！', 'error');
            Utils.copyToClipboard(c, '纯日文ASS');
        },

        assChineseOnly: function() {
            if (state.lyricData.times.length === 0) return Utils.showToast('暂无歌词数据！', 'error');
            const c = generateASS_SplitTwoStyle().replace(/Dialogue: 0,[^,]+,[^,]+,日文[^\n]*\n?/g, '');
            if(!c) return Utils.showToast('生成失败！', 'error');
            Utils.copyToClipboard(c, '纯中文ASS');
        },

        assBilingual: function() {
            if (state.lyricData.times.length === 0) return Utils.showToast('暂无歌词数据！', 'error');
            Utils.copyToClipboard(generateASS_BilingualN(), '双语ASS(\\N换行)');
        },

        assBilingualCN_JP: function() {
            if (state.lyricData.times.length === 0) return Utils.showToast('暂无歌词数据！', 'error');
            Utils.copyToClipboard(generateASS_BilingualCN_JP(), '双语ASS(中文\\N日文)');
        },

        assCustomFormat: function() {
            if (state.lyricData.times.length === 0) return Utils.showToast('暂无歌词数据！', 'error');
            Utils.copyToClipboard(generateASS_SplitTwoStyle(), '新格式ASS(分行样式)');
        },

        srt: function() {
            if (state.lyricData.times.length === 0) return Utils.showToast('暂无歌词数据！', 'error');
            Utils.copyToClipboard(generateSRT(), 'SRT字幕', '.srt');
        }
    };

    // ====================== 界面生成 ======================
    function createUI() {
        const old = document.getElementById('lyric-table-container');
        if (old) old.remove();

        const container = document.createElement('div');
        container.id = 'lyric-table-container';
        container.style.cssText = CONSTS.UI_STYLES.CONTAINER;

        // 点击外部关闭
        setTimeout(() => {
            const closeHandler = (e) => {
                const panel = document.getElementById('lyric-table-container');
                const btn = document.getElementById('lyric-trigger-btn');
                if (panel && !panel.contains(e.target) && btn && !btn.contains(e.target)) {
                    panel.remove();
                    document.removeEventListener('click', closeHandler);
                }
            };
            document.addEventListener('click', closeHandler);
        }, 100);

        // 1. 预设管理面板
        container.appendChild(createPresetPanel());

        // 2. 样式微调面板
        container.appendChild(createStylePanel());

        // 3. 特效管理面板
        container.appendChild(createEffectPanel());

        // 4. 时间轴微调面板
        container.appendChild(createTimeAdjustPanel());

        // 5. 复制按钮区
        container.appendChild(createButtonPanel());

        // 6. 歌词表格
        container.appendChild(createLyricTable());

        document.body.appendChild(container);
    }

    // 预设管理面板
    function createPresetPanel() {
        const pPanel = document.createElement('div');
        pPanel.style.cssText = 'background: #fff3cd; padding: 12px; border-radius: 6px; margin-bottom: 15px; border: 1px solid #ffeaa7;';
        pPanel.innerHTML = `<div style="font-weight: bold; font-size: 15px; margin-bottom: 10px; color: #856404;">📋 预设管理</div>`;

        const pRow = document.createElement('div');
        pRow.style.cssText = 'display: flex; gap: 10px; align-items: center; flex-wrap: wrap;';

        const pSel = document.createElement('select');
        pSel.style.cssText = 'padding: 6px 10px; border: 1px solid #ddd; border-radius: 4px; font-size: 13px; min-width: 150px;';

        function refreshPSel() {
            pSel.innerHTML = '';
            Object.keys(state.presets).forEach(n => {
                const o = document.createElement('option');
                o.value = n;
                o.textContent = n;
                if (n === state.currentPresetName) o.selected = true;
                pSel.appendChild(o);
            });
        }
        refreshPSel();

        pSel.onchange = () => {
            state.currentPresetName = pSel.value;
            state.currentStyles = state.presets[state.currentPresetName];
            GM_setValue(CONSTS.STORAGE_KEYS.CURRENT_PRESET, state.currentPresetName);
            document.querySelector('#style-panel-container').innerHTML = '';
            document.querySelector('#style-panel-container').appendChild(createStyleControls('japanese', '日文样式'));
            document.querySelector('#style-panel-container').appendChild(createStyleControls('chinese', '中文样式'));
            document.querySelector('#style-panel-container').appendChild(createStyleControls('bilingual', '双语样式'));
        };

        const savePBtn = createButton('💾 保存当前', '#28a745', () => {
            const n = prompt('请输入新预设名称：');
            if (!n) return;
            if (CONSTS.DEFAULT_PRESETS[n]) return Utils.showToast('预设名已存在！', 'error');

            state.presets[n] = JSON.parse(JSON.stringify(state.currentStyles));
            Utils.storage.set(CONSTS.STORAGE_KEYS.PRESETS, state.presets);
            state.currentPresetName = n;
            GM_setValue(CONSTS.STORAGE_KEYS.CURRENT_PRESET, n);
            refreshPSel();
            Utils.showToast('保存成功！', 'success');
        });

        const delPBtn = createButton('🗑️ 删除当前', '#dc3545', () => {
            if (Object.keys(state.presets).length <= 1) return Utils.showToast('至少保留一个预设！', 'error');
            if (confirm(`确定删除「${state.currentPresetName}」吗？`)) {
                delete state.presets[state.currentPresetName];
                Utils.storage.set(CONSTS.STORAGE_KEYS.PRESETS, state.presets);

                state.currentPresetName = Object.keys(state.presets)[0];
                state.currentStyles = state.presets[state.currentPresetName];
                GM_setValue(CONSTS.STORAGE_KEYS.CURRENT_PRESET, state.currentPresetName);

                refreshPSel();
                document.querySelector('#style-panel-container').innerHTML = '';
                document.querySelector('#style-panel-container').appendChild(createStyleControls('japanese', '日文样式'));
                document.querySelector('#style-panel-container').appendChild(createStyleControls('chinese', '中文样式'));
                document.querySelector('#style-panel-container').appendChild(createStyleControls('bilingual', '双语样式'));

                Utils.showToast('删除成功！', 'success');
            }
        });

        pRow.appendChild(document.createTextNode('当前：'));
        pRow.appendChild(pSel);
        pRow.appendChild(savePBtn);
        pRow.appendChild(delPBtn);
        pPanel.appendChild(pRow);

        return pPanel;
    }

    // 样式微调面板
    function createStylePanel() {
        const sPanel = document.createElement('div');
        sPanel.style.cssText = 'background: #f8f9fa; padding: 10px; border-radius: 6px; margin-bottom: 15px; border: 1px solid #e9ecef;';
        sPanel.innerHTML = `<div style="font-weight: bold; font-size: 14px; margin-bottom: 8px; color: #333;">🎨 样式微调</div>`;

        const sContainer = document.createElement('div');
        sContainer.id = 'style-panel-container';
        sContainer.appendChild(createStyleControls('japanese', '日文样式'));
        sContainer.appendChild(createStyleControls('chinese', '中文样式'));
        sContainer.appendChild(createStyleControls('bilingual', '双语样式'));

        sPanel.appendChild(sContainer);
        return sPanel;
    }

    // 样式控件生成
    function createStyleControls(key, label) {
        const s = state.currentStyles[key];

        const groupWrap = document.createElement('div');
        groupWrap.style.cssText = 'margin-bottom: 15px; padding-bottom: 15px; border-bottom: 1px dashed #ddd;';

        const titleRow = document.createElement('div');
        titleRow.style.cssText = 'font-size: 14px; font-weight: bold; color: #444; margin-bottom: 10px;';
        titleRow.textContent = label;
        groupWrap.appendChild(titleRow);

        // 第一行：字体、颜色、边框
        const row1 = document.createElement('div');
        row1.style.cssText = 'display: flex; gap: 10px; align-items: center; margin-bottom: 8px; flex-wrap: wrap;';

        // 第二行：对齐、边距、样式、间距
        const row2 = document.createElement('div');
        row2.style.cssText = 'display: flex; gap: 10px; align-items: center; flex-wrap: wrap;';

        // 字体大小
        const fsSel = createSelect(CONSTS.OPTIONS.FONT_SIZES, s.fontSize, (val) => {
            state.currentStyles[key].fontSize = parseInt(val);
            saveCustomPreset();
        }, (x) => `${x}px`);
        row1.appendChild(document.createTextNode('字体：'));
        row1.appendChild(fsSel);

        // 边框颜色
        const colorContainer = document.createElement('div');
        colorContainer.style.cssText = 'display: flex; align-items: center; gap: 5px;';

        const outlineColors = { ...CONSTS.COLORS.COMMON, "----- 其他颜色 -----": "separator", ...CONSTS.COLORS.EXTENDED };
        const ocSel = createSelectWithSeparator(outlineColors, s.outlineColor, (val) => {
            if (val !== "separator") {
                state.currentStyles[key].outlineColor = val;
                saveCustomPreset();
            }
        });

        const customColorInput = document.createElement('input');
        customColorInput.type = 'text';
        customColorInput.placeholder = '自定义色值 (&H00XXXXXX)';
        customColorInput.style.cssText = 'padding: 4px; border-radius: 4px; border: 1px solid #ccc; width: 120px;';

        const customColorBtn = createButton('应用', '#1890ff', () => {
            const customValue = customColorInput.value.trim();
            if (customValue) {
                state.currentStyles[key].outlineColor = customValue;
                ocSel.value = customValue;

                let hasCustom = false;
                for (let i = 0; i < ocSel.options.length; i++) {
                    if (ocSel.options[i].text.includes('自定义')) {
                        ocSel.options[i].text = `自定义 (${customValue})`;
                        ocSel.options[i].value = customValue;
                        hasCustom = true;
                        break;
                    }
                }

                if (!hasCustom) {
                    const customOption = document.createElement('option');
                    customOption.value = customValue;
                    customOption.textContent = `自定义 (${customValue})`;
                    ocSel.appendChild(customOption);
                }

                ocSel.value = customValue;
                customColorInput.value = '';
                saveCustomPreset();
                Utils.showToast('自定义颜色已应用！', 'success');
            } else {
                Utils.showToast('请输入有效的颜色值！', 'error');
            }
        }, 'padding: 4px 8px; font-size: 12px;');

        colorContainer.appendChild(ocSel);
        colorContainer.appendChild(customColorInput);
        colorContainer.appendChild(customColorBtn);

        row1.appendChild(document.createTextNode('颜色：'));
        row1.appendChild(colorContainer);

        // 边框大小
        const osSel = createSelect(CONSTS.OPTIONS.OUTLINE_SIZES, s.outlineSize, (val) => {
            state.currentStyles[key].outlineSize = parseFloat(val);
            saveCustomPreset();
        }, (x) => `边${x}`);
        row1.appendChild(document.createTextNode('边框：'));
        row1.appendChild(osSel);

        // 对齐方式
        const alSel = createSelect(CONSTS.OPTIONS.ALIGNMENTS, s.align, (val) => {
            state.currentStyles[key].align = parseInt(val);
            saveCustomPreset();
        }, (x) => x.text, (x) => x.val);
        row2.appendChild(document.createTextNode('对齐：'));
        row2.appendChild(alSel);

        // 下边距
        const mvInput = createInput('number', s.marginV, (val) => {
            state.currentStyles[key].marginV = parseInt(val) || 0;
            saveCustomPreset();
        }, 'padding: 4px; border-radius: 4px; border: 1px solid #ccc; width: 60px;', '边距');
        row2.appendChild(document.createTextNode('边距：'));
        row2.appendChild(mvInput);

        // 加粗
        const boldCb = createCheckbox(s.bold === -1 || s.bold === 1, (checked) => {
            state.currentStyles[key].bold = checked ? -1 : 0;
            saveCustomPreset();
        });
        const boldLbl = document.createElement('span');
        boldLbl.textContent='B';
        boldLbl.style.cssText='font-size:12px; font-weight:bold; margin-right: 8px;';
        row2.appendChild(boldCb);
        row2.appendChild(boldLbl);

        // 斜体
        const itCb = createCheckbox(s.italic === -1 || s.italic === 1, (checked) => {
            state.currentStyles[key].italic = checked ? -1 : 0;
            saveCustomPreset();
        });
        const itLbl = document.createElement('span');
        itLbl.textContent='I';
        itLbl.style.cssText='font-size:12px; font-style:italic; margin-right: 8px;';
        row2.appendChild(itCb);
        row2.appendChild(itLbl);

        // 字间距
        const spInput = createInput('number', s.spacing, (val) => {
            state.currentStyles[key].spacing = parseInt(val) || 0;
            saveCustomPreset();
        }, 'padding: 4px; border-radius: 4px; border: 1px solid #ccc; width: 50px;', '间距');
        const spLbl = document.createElement('span');
        spLbl.textContent='间距';
        spLbl.style.cssText='font-size:12px; margin-right: 4px;';
        row2.appendChild(spLbl);
        row2.appendChild(spInput);

        groupWrap.appendChild(row1);
        groupWrap.appendChild(row2);

        return groupWrap;
    }

    // 特效管理面板
    function createEffectPanel() {
        const ePanel = document.createElement('div');
        ePanel.style.cssText = 'background: #e7f3ff; padding: 10px; border-radius: 6px; margin-bottom: 15px; border: 1px solid #b8daff;';
        ePanel.innerHTML = `<div style="font-weight: bold; font-size: 14px; margin-bottom: 8px; color: #004085;">✨ 歌词特效</div>`;

        const eContainer = document.createElement('div');

        const row = document.createElement('div');
        row.style.cssText = 'display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-bottom: 8px;';

        const sel = document.createElement('select');
        sel.style.cssText = 'padding: 6px 10px; border: 1px solid #ddd; border-radius: 4px; font-size: 13px; min-width: 150px;';

        function refreshESel() {
            sel.innerHTML = '';
            Object.keys(state.effects).forEach(n => {
                const o = document.createElement('option');
                o.value = n;
                o.textContent = n;
                if (n === state.currentEffectName) o.selected = true;
                sel.appendChild(o);
            });
        }
        refreshESel();

        sel.onchange = () => {
            state.currentEffectName = sel.value;
            state.currentEffectConfig = state.effects[state.currentEffectName];
            GM_setValue(CONSTS.STORAGE_KEYS.CURRENT_EFFECT, state.currentEffectName);
            refreshEParams(paramsRow);
        };

        row.appendChild(document.createTextNode('选择：'));
        row.appendChild(sel);

        const paramsRow = document.createElement('div');
        paramsRow.id = 'e-params';
        paramsRow.style.cssText = 'display: flex; gap: 15px; align-items: center; flex-wrap: wrap; margin-top: 8px; padding-top: 8px; border-top: 1px dashed #ccc; width: 100%;';

        refreshEParams(paramsRow);
        row.appendChild(paramsRow);
        eContainer.appendChild(row);
        ePanel.appendChild(eContainer);

        return ePanel;
    }

    // 特效参数刷新
    function refreshEParams(container) {
        container.innerHTML = '';
        const cfg = state.currentEffectConfig;

        const addInput = (label, key, type='number', placeholder='') => {
            const w = document.createElement('div');
            const l = document.createElement('span');
            l.style.cssText='font-size:12px; margin-right:5px;';
            l.textContent=label;

            const i = createInput(type, cfg.params[key] ?? '', (val) => {
                let value = val;
                if(type==='number') value = parseFloat(val) || 0;
                state.currentEffectConfig.params[key] = value;
                state.effects[state.currentEffectName] = state.currentEffectConfig;
                Utils.storage.set(CONSTS.STORAGE_KEYS.EFFECTS, state.effects);
            }, 'width:80px; padding:3px; border:1px solid #ccc; border-radius:3px;', placeholder);

            w.appendChild(l);
            w.appendChild(i);
            container.appendChild(w);
        };

        if (cfg.type === "fade") {
            addInput('淡入(ms)', 'fadeIn');
            addInput('淡出(ms)', 'fadeOut');
        } else if (cfg.type === "blur") {
            addInput('模糊度', 'blurAmount');
            addInput('持续(ms)', 'blurTime');
        } else if (cfg.type === "glow") {
            addInput('边框', 'bord');
            addInput('颜色', 'color', 'text');
            addInput('模糊', 'blur');
            addInput('边缘', 'be');
        } else if (cfg.type === "karaoke") {
            const tip = document.createElement('span');
            tip.style.cssText='font-size:12px;color:#666;line-height:1.5;';
            tip.innerHTML = `(注：K轴仅在生成ASS时生效<br/>⏱️ 时间逻辑：按句子总时长平均分配每个字的时长，最少100ms/字，使用\\kf淡入效果)`;
            container.appendChild(tip);
        } else if (cfg.type === "custom") {
            const w = document.createElement('div');
            w.style.cssText='display:flex; flex-direction:column; gap:5px; width:100%;';

            const l = document.createElement('span');
            l.style.cssText='font-size:12px;';
            l.textContent='自定义代码 (示例：{\\fad(200,200)})';

            const i = document.createElement('textarea');
            i.placeholder='输入ASS特效代码...';
            i.style.cssText='width:100%; min-height:60px; padding:5px; border:1px solid #ccc; border-radius:3px;';
            i.value = cfg.params.code || '';

            i.oninput = () => {
                state.currentEffectConfig.params.code = i.value;
                state.effects[state.currentEffectName] = state.currentEffectConfig;
                Utils.storage.set(CONSTS.STORAGE_KEYS.EFFECTS, state.effects);
            };

            const saveBtn = createButton('💾 保存此代码为新预设', '#28a745', () => {
                const n = prompt('请输入新特效名称：');
                if (!n) return;
                if (CONSTS.DEFAULT_EFFECTS[n]) return Utils.showToast('特效名已存在！', 'error');

                state.effects[n] = { type: "custom", params: { code: i.value } };
                Utils.storage.set(CONSTS.STORAGE_KEYS.EFFECTS, state.effects);
                state.currentEffectName = n;
                GM_setValue(CONSTS.STORAGE_KEYS.CURRENT_EFFECT, n);

                const sel = document.querySelector('#e-params').parentNode.querySelector('select');
                sel.innerHTML = '';
                Object.keys(state.effects).forEach(name => {
                    const o = document.createElement('option');
                    o.value = name;
                    o.textContent = name;
                    if (name === state.currentEffectName) o.selected = true;
                    sel.appendChild(o);
                });

                Utils.showToast('保存成功！', 'success');
            }, 'padding: 4px 10px; font-size: 12px; width: fit-content;');

            w.appendChild(l);
            w.appendChild(i);
            w.appendChild(saveBtn);
            container.appendChild(w);
        }
    }

    // 时间轴微调面板
    function createTimeAdjustPanel() {
        const tPanel = document.createElement('div');
        tPanel.style.cssText = 'background: #fff3e6; padding: 12px; border-radius: 6px; margin-bottom: 15px; border: 1px solid #ffe0b2;';

        const tHeader = document.createElement('div');
        tHeader.style.cssText = 'font-weight: bold; font-size: 15px; color: #e65100; cursor: pointer; display: flex; justify-content: space-between;';
        tHeader.innerHTML = `<span>⏱️ 时间轴微调 (单位: 毫秒)</span><span id="t-toggle-icon">▶</span>`;

        const tContainer = document.createElement('div');
        tContainer.style.cssText = 'display: none; margin-top: 10px;';

        tHeader.onclick = () => {
            const isHidden = tContainer.style.display === 'none';
            tContainer.style.display = isHidden ? 'block' : 'none';
            document.getElementById('t-toggle-icon').textContent = isHidden ? '▼' : '▶';
        };

        // 时间调整控件
        const timeItems = [
            { key: 'overallOffset', label: '1. 整体向后偏移', desc: '(所有字幕统一延后)' },
            { key: 'startOffset', label: '2. 开始时间额外', desc: '(仅每句开始)' },
            { key: 'endExtraOffset', label: '3. 结束时间额外', desc: '(仅每句结束)' },
            { key: 'fixedDuration', label: '4. 强制持续时间', desc: '(0=禁用, 如5000)' }
        ];

        timeItems.forEach(item => {
            const row = document.createElement('div');
            row.style.cssText = 'display: flex; gap: 10px; align-items: center; margin-bottom: 8px; flex-wrap: wrap;';

            const lbl = document.createElement('span');
            lbl.style.cssText = 'width: 200px; font-size: 13px;';
            lbl.textContent = item.label;

            const i = createInput('number', state.timeAdjust[item.key], (val) => {
                state.timeAdjust[item.key] = parseInt(val) || 0;
                Utils.storage.set(CONSTS.STORAGE_KEYS.TIME_ADJUST, state.timeAdjust);
            }, 'padding: 6px; border: 1px solid #ddd; border-radius: 4px; width: 120px;', '0');

            const h = document.createElement('span');
            h.style.cssText='font-size:12px;color:#666;';
            h.textContent=item.desc;

            row.appendChild(lbl);
            row.appendChild(i);
            row.appendChild(h);
            tContainer.appendChild(row);
        });

        tPanel.appendChild(tHeader);
        tPanel.appendChild(tContainer);

        return tPanel;
    }

    // 按钮面板
    function createButtonPanel() {
        const btnContainer = document.createElement('div');

        // 第一行：纯文本
        const bar1 = document.createElement('div');
        bar1.style.cssText = 'display: flex; gap: 10px; margin-bottom: 10px; flex-wrap: wrap;';

        bar1.appendChild(createButton('只复制日文', '#1677ff', () => CopyHandlers.singleType('jp')));
        bar1.appendChild(createButton('只复制中文', '#52c41a', () => CopyHandlers.singleType('cn')));
        bar1.appendChild(createButton('复制双语(制表符)', '#fa8c16', () => CopyHandlers.singleType('both')));

        // 第二行：格式
        const bar2 = document.createElement('div');
        bar2.style.cssText = 'display: flex; gap: 10px; margin-bottom: 15px; flex-wrap: wrap;';

        bar2.appendChild(createButton('复制纯日文ASS', '#1890ff', CopyHandlers.assJapaneseOnly));
        bar2.appendChild(createButton('复制纯中文ASS', '#52c41a', CopyHandlers.assChineseOnly));
        bar2.appendChild(createButton('复制双语ASS(\\N)', '#722ed1', CopyHandlers.assBilingual));
        bar2.appendChild(createButton('复制双语(中/日\\N)', '#722ed1', CopyHandlers.assBilingualCN_JP));
        bar2.appendChild(createButton('复制ASS(分行)', '#eb2f96', CopyHandlers.assCustomFormat));
        bar2.appendChild(createButton('复制SRT', '#13c2c2', CopyHandlers.srt));

        const closeBtn = createButton('关闭', '#ff4d4f', () => {
            document.getElementById('lyric-table-container').remove();
        });
        closeBtn.style.marginLeft = 'auto';
        bar2.appendChild(closeBtn);

        btnContainer.appendChild(bar1);
        btnContainer.appendChild(bar2);

        return btnContainer;
    }

    // 歌词表格
    function createLyricTable() {
        const table = document.createElement('table');
        table.style = 'width: 100%; border-collapse: collapse; font-size: 14px;';

        const thead = document.createElement('thead');
        const headerRow = document.createElement('tr');
        headerRow.style.background = '#f5f5f5';

        const headers = [
            { text: '时间', style: 'padding: 8px; border: 1px solid #ddd; text-align: center; width: 10%;' },
            { text: '日文', style: 'padding: 8px; border: 1px solid #ddd; text-align: left; width: 45%;' },
            { text: '中文', style: 'padding: 8px; border: 1px solid #ddd; text-align: left; width: 45%;' }
        ];

        headers.forEach(h => {
            const th = document.createElement('th');
            th.style.cssText = h.style;
            th.textContent = h.text;
            headerRow.appendChild(th);
        });

        thead.appendChild(headerRow);
        table.appendChild(thead);

        const tbody = document.createElement('tbody');
        state.lyricData.times.forEach((t, idx) => {
            const tr = document.createElement('tr');
            tr.style.background = idx % 2 === 0 ? '#fff' : '#f9f9f9';

            const timeTd = document.createElement('td');
            timeTd.style.cssText = 'padding: 6px; border: 1px solid #ddd; text-align: center;';
            timeTd.textContent = t;

            const jpTd = document.createElement('td');
            jpTd.style.cssText = 'padding: 6px; border: 1px solid #ddd; line-height: 1.5;';
            jpTd.textContent = state.lyricData.origin[t] || '无';

            const cnTd = document.createElement('td');
            cnTd.style.cssText = 'padding: 6px; border: 1px solid #ddd; line-height: 1.5;';
            cnTd.textContent = state.lyricData.trans[t] || '无';

            tr.appendChild(timeTd);
            tr.appendChild(jpTd);
            tr.appendChild(cnTd);
            tbody.appendChild(tr);
        });

        table.appendChild(tbody);
        return table;
    }

    // ====================== 辅助UI函数 ======================
    function createButton(text, bgColor, onClick, customStyle = '') {
        const btn = document.createElement('button');
        btn.innerText = text;
        btn.style.cssText = `${CONSTS.UI_STYLES.BTN_BASE}; background:${bgColor}; ${customStyle}`;
        btn.onclick = onClick;
        return btn;
    }

    function createSelect(options, selectedValue, onChange, textFormatter = (x) => x, valueFormatter = (x) => x) {
        const sel = document.createElement('select');
        sel.style.cssText = 'padding: 4px; border-radius: 4px; border: 1px solid #ccc;';

        options.forEach(opt => {
            const o = document.createElement('option');
            o.value = valueFormatter(opt);
            o.textContent = textFormatter(opt);
            if (valueFormatter(opt) === selectedValue) o.selected = true;
            sel.appendChild(o);
        });

        sel.onchange = () => onChange(sel.value);
        return sel;
    }

    function createSelectWithSeparator(options, selectedValue, onChange) {
        const sel = document.createElement('select');
        sel.style.cssText = 'padding: 4px; border-radius: 4px; border: 1px solid #ccc; min-width: 150px;';

        Object.entries(options).forEach(([name, value]) => {
            const o = document.createElement('option');
            o.value = value;
            o.textContent = name;

            if (value === "separator") {
                o.disabled = true;
                o.style.cssText = 'color: #999; font-style: italic;';
            }

            if (value === selectedValue) o.selected = true;
            sel.appendChild(o);
        });

        sel.onchange = () => onChange(sel.value);
        return sel;
    }

    function createInput(type, value, onChange, customStyle = '', placeholder = '') {
        const input = document.createElement('input');
        input.type = type;
        input.value = value;
        input.placeholder = placeholder;
        input.style.cssText = customStyle;

        input.onchange = () => onChange(input.value);
        return input;
    }

    function createCheckbox(checked, onChange) {
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = checked;
        cb.style.cssText = 'margin-right: 2px;';

        cb.onchange = () => onChange(cb.checked);
        return cb;
    }

    // 保存自定义预设
    function saveCustomPreset() {
        if (!CONSTS.DEFAULT_PRESETS[state.currentPresetName]) {
            state.presets[state.currentPresetName] = state.currentStyles;
            Utils.storage.set(CONSTS.STORAGE_KEYS.PRESETS, state.presets);
        }
    }

    // ====================== 歌词获取与解析 ======================
    function getSongId() {
        const url = window.location.href + window.location.hash;
        const m = url.match(/song\?id=(\d+)/) || url.match(/\/song\/(\d+)/);
        return m ? m[1] : null;
    }

    function getASSHeader() {
        const safeTitle = (state.songTitle || '网易云音乐歌词').replace(/[\r\n]/g, ' ').trim();
        return CONSTS.ASS_HEADER.replace('Title: 网易云音乐歌词', `Title: ${safeTitle}`);
    }

    function fetchSongTitle(songId) {
        return new Promise((resolve) => {
            GM_xmlhttpRequest({
                method: 'GET',
                url: `https://music.163.com/api/song/detail/?id=${encodeURIComponent(songId)}&ids=[${encodeURIComponent(songId)}]`,
                headers: { 'Referer': 'https://music.163.com/' },
                timeout: 10000,
                onload: function(response) {
                    try {
                        const data = JSON.parse(response.responseText);
                        const song = data.songs?.find(item => String(item.id) === String(songId));
                        resolve(song?.name || '');
                    } catch (e) {
                        console.warn('歌曲信息解析失败:', e);
                        resolve('');
                    }
                },
                onerror: () => resolve(''),
                ontimeout: () => resolve('')
            });
        });
    }
    function parseLyric(lyricText) {
        const obj = {};
        if (!lyricText) return obj;

        // 修复歌词解析正则，支持更多格式
        const r = /\[(\d{1,2}[:\.]\d{2}[:\.]\d{1,3})\]([\s\S]*?)(?=\[\d{1,2}[:\.]|$)/g;
        let match;

        while ((match = r.exec(lyricText)) !== null) {
            const t = Utils.time.normalize(match[1]);
            const c = match[2].trim();
            if (c && !c.includes('[')) { // 过滤掉时间戳标记
                obj[t] = c;
            }
        }

        return obj;
    }

    async function fetchLyric() {
        if (state.isProcessing) return Utils.showToast('正在提取，请稍候...', 'info');

        const songId = getSongId();
        if (!songId) return Utils.showToast('未检测到歌曲ID！', 'error');

        state.isProcessing = true;
        state.currentSongId = songId;
        state.songTitle = await fetchSongTitle(songId);
        if (getSongId() !== songId) {
            state.isProcessing = false;
            return Utils.showToast('歌曲已切换，请重新提取', 'info');
        }

        GM_xmlhttpRequest({
            method: 'GET',
            url: `https://music.163.com/api/song/lyric?id=${songId}&lv=1&kv=1&tv=-1`,
            headers: { 'Referer': 'https://music.163.com/' },
            timeout: 10000,
            onload: function(r) {
                try {
                    const data = JSON.parse(r.responseText);
                    if (data.code !== 200) return Utils.showToast(`接口错误：${data.message || '未知错误'}`, 'error');

                    const origin = parseLyric(data.lrc?.lyric || '');
                    const trans = parseLyric(data.tlyric?.lyric || '');
                    const times = [...new Set([...Object.keys(origin), ...Object.keys(trans)])].sort((a, b) => Utils.time.toMs(a) - Utils.time.toMs(b));

                    state.lyricData = { origin, trans, times };
                    createUI();
                    if (!state.songTitle) Utils.showToast('歌曲名获取失败，导出标题将使用默认名称', 'info');
                } catch (e) {
                    Utils.showToast(`解析失败：${e.message}`, 'error');
                    console.error('歌词解析错误:', e);
                } finally {
                    state.isProcessing = false;
                }
            },
            onerror: function() {
                Utils.showToast('请求失败！请检查网络或稍后重试', 'error');
                state.isProcessing = false;
            },
            ontimeout: function() {
                Utils.showToast('请求超时！请检查网络或稍后重试', 'error');
                state.isProcessing = false;
            }
        });
    }
    // ====================== 批量搜索歌词 ======================
    const batchHeader = [
        `脚本版本：${GM_info.script.version}`,
        '脚本路径：https://raw.githubusercontent.com/Marica7731/netease-lyrics-userscript/main/%E7%BD%91%E6%98%93%E4%BA%91%E9%9F%B3%E4%B9%90%E6%AD%8C%E8%AF%8D%E6%8F%90%E5%8F%96.user.js'
    ];
    const batchLogs = [...batchHeader];
    function batchLog(message) {
        const time = new Date().toLocaleTimeString('zh-CN', { hour12: false });
        batchLogs.push(`[${time}] ${message}`);
        const view = document.getElementById('netease-batch-log-content');
        if (view && !view.hidden) {
            const follow = view.scrollHeight - view.scrollTop - view.clientHeight < 32;
            batchAppendLog(view, batchLogs.at(-1));
            if (follow) view.scrollTop = view.scrollHeight;
        }
    }

    function batchAppendLog(view, line) {
        const row = document.createElement('div');
        if (/失败|错误|超时|HTTP [45]\d\d|API code=[45]\d\d|返回 405/.test(line)) row.className = 'nl-error';
        row.textContent = line;
        view.appendChild(row);
    }

    function batchRequestJson(url, params, label = '歌词接口', method = 'GET') {
        const body = Object.entries(params).map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`).join('&');
        const startedAt = Date.now();
        const headers = { Referer: 'https://music.163.com/' };
        if (method === 'POST') {
            headers['Content-Type'] = 'application/x-www-form-urlencoded';
            headers['User-Agent'] = 'Mozilla/5.0';
        }
        return new Promise((resolve, reject) => {
            const fail = (message, status) => {
                batchLog(label + '失败：' + message + '，耗时 ' + (Date.now() - startedAt) + 'ms');
                reject(Object.assign(new Error(message), { status }));
            };
            GM_xmlhttpRequest({
                method, headers, timeout: 15000,
                url: method === 'GET' && body ? url + '?' + body : url,
                data: method === 'POST' ? body : undefined,
                onload: response => {
                    const status = response.status;
                    if (status < 200 || status >= 300) return fail('HTTP ' + status, status);
                    let data;
                    try { data = JSON.parse(response.responseText); }
                    catch { return fail('HTTP ' + status + '，响应不是有效 JSON'); }
                    if (!data || typeof data !== 'object') return fail('响应格式异常');
                    if (data.code !== undefined && Number(data.code) !== 200) {
                        return fail('HTTP ' + status + '，API ' + data.code + (data.message ? '：' + data.message : ''), Number(data.code));
                    }
                    batchLog(label + '响应：HTTP ' + status + '，耗时 ' + (Date.now() - startedAt) + 'ms');
                    resolve(data);
                },
                onerror: () => fail('网络错误'),
                ontimeout: () => fail('请求超时'),
                onabort: () => fail('请求已取消')
            });
        });
    }

    function batchRequestJsonPost(url, params) {
        return batchRequestJson(url, params, '搜索接口', 'POST');
    }

    async function batchRetry405(requestFactory, label) {
        for (let attempt = 0; attempt < 3; attempt += 1) {
            try {
                return await requestFactory();
            } catch (error) {
                if (error.status !== 405 || attempt === 2) throw error;
                const waitMs = attempt === 0 ? 5000 : 10000;
                batchLog(`${label} 返回 405，${waitMs / 1000} 秒后进行第 ${attempt + 2}/3 次请求`);
                await new Promise(resolve => setTimeout(resolve, waitMs));
            }
        }
    }

    function batchLyricText(line) {
        return String(line || '')
            .replace(/^\s*(?:\[(?:ar|al|by|offset|ti|length):[^\]]*\]\s*)+/i, '')
            .replace(/\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]/g, '')
            .trim();
    }

    function batchIsLyricMetadataLine(value) {
        const credit = /^(?:作[词詞曲]|[编編]曲|[词詞]曲|[词詞曲]|演唱|[制製]作人?|监制|監製|出品|和[声聲]|[录錄]音|混音|母[带帶]|lyrics by|composed by|arranged by)(?:\s*[:：]\s*|\s+)\S/i;
        const description = /(?:TV\s*动画|动画插曲|主题曲|片头曲|片尾曲|TV\s*アニメ|挿入歌|主題歌|オープニングテーマ|エンディングテーマ)/i;
        return credit.test(value) || (description.test(value) && /[）)]\s*[-—]\s*\S/.test(value))
            || /^(?:纯音乐[，, ]*请欣赏|纯音乐|此歌曲为没有填词的纯音乐|暂无歌词|没有歌词|无歌词|instrumental)[。.!！]?$/i.test(value);
    }

    function batchParseLyrics(text, song) {
        const rows = String(text || '').split(/\r?\n/).map(line => {
            const stamps = [...line.matchAll(/\[(\d{1,2}):([0-5]\d)(?:[.:](\d{1,3}))?\]/g)];
            const times = stamps.map(([, min, sec, frac = '']) =>
                (Number(min) * 60 + Number(sec)) * 1000 + Number(frac.padEnd(3, '0')));
            return { times, text: batchLyricText(line) };
        });
        const filled = rows.filter(row => row.text);
        // 只在片头有明确演唱署名时，连同前面的标题和作品名一起去掉。
        const singer = filled.slice(0, 5).findIndex(row => {
            const match = row.text.match(/^(?:歌|唄|歌唱|演唱)(?:\s*[:：]\s*|\s+)(.+)$/);
            return match && batchMatchScore(song, match[1]).artistHits > 0;
        });
        if (singer >= 0) {
            const header = singer <= 2 && batchNormalizeArtist(filled[0].text) === batchNormalizeArtist(song.name);
            for (let i = header ? 0 : singer; i <= singer; i++) filled[i].text = '';
        }
        const timed = [];
        const plain = [];
        for (const row of rows) {
            const content = batchIsLyricMetadataLine(row.text) ? '' : row.text;
            if (content) plain.push(content);
            // 空时间标签仍然是上一句的结束标记，避免字幕跨过间奏。
            for (const startMs of row.times) timed.push({ startMs, text: content });
        }
        timed.sort((a, b) => a.startMs - b.startMs);
        const timedLyrics = [];
        for (let i = 0; i < timed.length; i++) {
            const row = timed[i];
            if (!row.text) continue;
            if (timed[i + 1]?.startMs > row.startMs) row.endMs = timed[i + 1].startMs;
            timedLyrics.push(row);
        }
        if (timedLyrics.length) return { timedLyrics, hasTimestamps: true };
        return {
            timedLyrics: plain.map((text, i) => ({ startMs: i * 3000, text })),
            hasTimestamps: false,
            reason: filled.length ? '只有署名、说明或纯音乐标记' : '没有歌词内容'
        };
    }

    // 只解析当前响应中的原文。逐字格式的行头给出毫秒起点和持续时间。
    function batchReadLyricResponse(data, song) {
        if (data.nolyric) return { reason: '接口标记为纯音乐' };
        const lrc = batchParseLyrics(data.lrc?.lyric, song);
        if (lrc.hasTimestamps) return { ...lrc, source: 'LRC' };
        for (const key of ['yrc', 'klyric']) {
            const raw = data[key]?.lyric;
            if (!raw) continue;
            const timedLyrics = [];
            for (const line of raw.split(/\r?\n/)) {
                const match = line.match(/^\s*\[(\d+),(\d+)\](.*)$/);
                if (!match || Number(match[2]) <= 0) continue;
                const text = match[3].replace(/\(\d+,\d+,\d+\)/g, '').trim();
                if (!text || batchIsLyricMetadataLine(text)) continue;
                const startMs = Number(match[1]);
                timedLyrics.push({ startMs, endMs: startMs + Number(match[2]), text });
            }
            if (timedLyrics.length) {
                timedLyrics.sort((a, b) => a.startMs - b.startMs);
                return { timedLyrics, hasTimestamps: true, source: key };
            }
        }
        if (lrc.timedLyrics.length) return { ...lrc, source: '无时间戳原文' };
        if (data.uncollected) return { reason: '接口标记为未收录' };
        if (data.yrc?.lyric || data.klyric?.lyric) return { reason: '逐字数据没有可用正文' };
        return { reason: data.lrc?.lyric?.trim() ? lrc.reason : '接口未返回歌词正文' };
    }

    function batchAssTime(milliseconds) {
        const total = Math.max(0, Math.round(milliseconds));
        const hours = Math.floor(total / 3600000);
        const minutes = Math.floor((total % 3600000) / 60000);
        const seconds = Math.floor((total % 60000) / 1000);
        const centiseconds = Math.floor((total % 1000) / 10);
        return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(centiseconds).padStart(2, '0')}`;
    }

    function batchAssEscape(text) {
        return String(text).replace(/[{}]/g, value => value === '{' ? '\\{' : '\\}').replace(/\r?\n/g, '\\N');
    }

    function batchArtists(song) {
        return (song.artists?.length ? song.artists : song.ar?.length ? song.ar : [song.artist]).filter(Boolean);
    }

    function batchArtistNames(song) {
        return batchArtists(song).map(artist => typeof artist === 'string' ? artist : artist.name)
            .filter(Boolean).join('、') || '未知';
    }

    function batchNormalizeArtist(value) {
        return String(value || '').normalize('NFKC').toLowerCase()
            .replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 96))
            .replace(/[^\p{L}\p{N}]/gu, '');
    }

    function batchCleanCredit(value) {
        return value.normalize('NFKC')
            .replace(/\s*\[(?:TVアニメ|アニメ|映画|ドラマ|テレビドラマ)[^\]]*\]\s*$/i, '')
            .replace(/_sub$/i, '')
            .replace(/^SawanoHiroyuki(?:\[nZk\]|『nZk』)\s*[:;]?\s*(.+)$/i, 'SawanoHiroyuki[nZk] feat. $1')
            .replace(/\s+·\s+/g, '、').trim();
    }

    function batchArtistKey(value) {
        const key = batchNormalizeArtist(value).replace(/奧/g, '奥');
        if (key === 'たまぁずp') return 'たまぁず';
        if (value.normalize('NFKC').trim().toLowerCase() === 'ika_mo') return 'ika';
        if (key === 'vflower') return 'flower';
        if (key === '重音てとsv') return '重音てと';
        return key;
    }

    function batchArtistParts(value) {
        return value.normalize('NFKC')
            .split(/\s*(?:[,、&+\/=×†()]|\b(?:feat(?:uring)?|ft|starring|with|meets|cv)\b\.?)\s*/i)
            .map(part => part.trim()).filter(Boolean);
    }

    // 团名后列出的多位成员用于区分同一团体的不同演唱版本。
    function batchArtistRoster(value) {
        const credit = value.normalize('NFKC').match(/^([^()]+)\(([^()]*、[^()]*)\)$/);
        if (!credit) return [];
        const group = batchNormalizeArtist(credit[1]);
        // 角色名与网易云的声优署名对应。仅用于该团体，不能作为通用艺名别名。
        // https://king-cr.jp/special/negima_oad2/staff.html
        const cast = group === batchNormalizeArtist('麻帆良学園中等部2-A') ? {
            '相坂さよ': ['白鳥由里'], '明石裕奈': ['木村まどか'], '朝倉和美': ['笹川亜矢奈'],
            '綾瀬夕映': ['桑谷夏子'], '和泉亜子': ['山川琴美'], '大河内アキラ': ['浅倉杏美', '山本杏美']
        } : {};
        return credit[2].split('、').map(name => name.trim()).filter(Boolean)
            .map(name => [name, ...(Object.hasOwn(cast, name) ? cast[name] : [])].map(batchNormalizeArtist));
    }

    function batchMatchScore(song, matchText) {
        // 团名的前缀是署名的一部分，不能把 =LOVE、≠ME 当成 LOVE、ME。
        const prefix = matchText.normalize('NFKC').match(/^[=≠]/)?.[0];
        const terms = new Map();
        for (const part of batchArtistParts(matchText)) {
            const key = batchArtistKey(part);
            if (key) terms.set(key, part.split('・').map(batchArtistKey).filter(Boolean));
        }
        const names = new Set();
        for (const artist of batchArtists(song)) {
            const values = typeof artist === 'string' ? [artist] :
                [artist.name, artist.alias, artist.alia, artist.trans, artist.tns].flat();
            for (const value of values.filter(v => typeof v === 'string')) {
                if (prefix && !value.normalize('NFKC').startsWith(prefix)) continue;
                for (const part of [value, ...batchArtistParts(value)]) {
                    const key = batchArtistKey(part);
                    if (part === value || key.length > 1) names.add(key);
                }
            }
        }
        // 仅在完整署名等于返回的全部歌手时兼容空格连接，不能随意拆英文艺名。
        const artists = batchArtists(song);
        if (!prefix && artists.length > 1 && /\s/.test(matchText) &&
                batchArtistKey(matchText) === artists.map(a => batchArtistKey(a.name || a)).join('')) {
            return { total: 1, artistHits: 1, guestMatch: true };
        }
        // 有些条目只列成员。整组成员一致时才按团名接受，不能只命中一人。
        const members = {
            happyclover: ['花守ゆみり', '白石晴香', '安野希世乃', '山村響', '吉岡茉祐'],
            '歌組雪月花': ['原田ひとみ', '茅野愛衣', '小倉唯']
        };
        const group = batchArtistKey(matchText);
        if (Object.hasOwn(members, group) && members[group].every(person => names.has(batchArtistKey(person)))) {
            return { total: members[group].length, artistHits: members[group].length, guestMatch: true };
        }
        const roster = batchArtistRoster(matchText);
        if (roster.length > 1) {
            const artistHits = roster.filter(aliases => aliases.some(name => names.has(name))).length;
            return { total: roster.length, artistHits, guestMatch: artistHits === roster.length };
        }
        // 合作署名可能拆成多个歌手。单独的数字（如 7!!）也只匹配完整艺名。
        const matches = (term, group) => names.has(term)
            || (group.length > 1 && group.every(part => names.has(part)));
        const artistHits = [...terms].filter(([term, group]) => matches(term, group)).length;
        // feat. 明确指定演唱者，不能仅凭制作人相同就接受另一版。
        const guests = batchFeaturedArtists(matchText);
        const guestMatch = guests.every(guest => {
            const key = batchArtistKey(guest);
            return matches(key, terms.get(key) || []);
        });
        // 只命中合作者时留给手动选择，避免把同名翻唱当作原曲。
        const primary = matchText.split(/\b(?:feat(?:uring)?|ft)\b/i)[0];
        const primaryMatch = !guests.length || batchArtistParts(primary).some(part => {
            const key = batchArtistKey(part);
            return matches(key, terms.get(key) || []) || part.split('・').some(p => names.has(batchArtistKey(p)));
        });
        const joint = matchText.includes('†');
        return { total: terms.size, artistHits, guestMatch: guestMatch && primaryMatch && (!joint || artistHits === terms.size) };
    }

    function batchFeaturedArtists(value) {
        const credit = value.normalize('NFKC').match(/\b(?:feat(?:uring)?|ft)\b\.?\s*(.+)$/i);
        if (!credit) return [];
        // 角色名和括号内声优是同一人，优先取实际署名。
        const names = credit[1].replace(/[^,、&×()]+\(\s*(?:CV\s*[.:]?\s*)?([^)]+)\)/gi, '$1');
        return batchArtistParts(names);
    }

    function batchTitleKey(value) {
        // 德文 weiß 在曲库中也会误写成 weiβ。只折叠相同词尾，保留独立的希腊字母。
        return batchNormalizeArtist(value).replace(/霧/g, '雾').replace(/weiβ/g, 'weiss').replace(/ß/g, 'ss');
    }

    function batchTitleRank(song, title) {
        const wanted = batchTitleKey(title);
        if (!wanted) return song.name === title ? 3 : 0;
        const name = song.name.normalize('NFKC').trim();
        if (batchTitleKey(name) === wanted) return 3;
        // 副标题可能代表独立作品，不能只按分隔符前的部分命中。
        if (/[-~〜(\[]\s*(?:(?:love|another)\s+story\b|第[一二三四五六七八九十百\d]+[章話部])/i.test(name)) return 0;
        if (/\([^)]*$|\[[^\]]*$/.test(name)) return 0;
        const base = name.replace(/\s*(?:[([【「]|[~〜]|\s[-–—]\s|(?:originally performed by|covered by)\s).*$/i, '');
        if (batchTitleKey(base) === wanted) return 2;
        const clean = name.replace(/\s*\[\d{4} remaster(?:ed)?\]$/i, '')
            .replace(/(\p{Script=Han})\([\p{Script=Hiragana}]+\)/gu, '$1')
            .replace(/\s+feat(?:uring)?\.?\s+.+$/i, '');
        const key = batchTitleKey(clean);
        if (key === wanted || (wanted.length >= 8 && /[ァ-ヶ]ー?$/.test(title)
            && key.replace(/ー$/, '') === wanted.replace(/ー$/, ''))) return 2;
        const aliases = [song.tns, song.alias, song.alia, song.transNames].flat().filter(Boolean);
        return aliases.some(alias => batchTitleKey(alias) === wanted) ? 1 : 0;
    }

    function batchCover(name) {
        return /\b(?:cover(?:ed)?|mixed)\b|翻唱|翻自|カバー/i.test(name.normalize('NFKC'));
    }

    function batchRankMatchingSongs(songs, title, matchText) {
        return songs.map(song => ({
            song, titleRank: batchTitleRank(song, title), ...batchMatchScore(song, matchText)
        })).filter(item => item.titleRank && item.guestMatch && (!matchText || item.artistHits)
            && (!matchText || batchCover(title) || !batchCover(item.song.name)))
            .sort((a, b) => b.artistHits - a.artistHits || b.titleRank - a.titleRank);
    }

    function batchParseSearchInput(input, songs) {
        const value = String(input || '').trim();
        const dash = value.match(/^(.+?)(?:\s+-\s+|\t+)(.+)$/);
        if (dash) {
            const matchText = batchCleanCredit(dash[2].trim());
            const feat = dash[1].trim().match(/^(.+?)\s+feat(?:uring)?\.\s*(.+)$/i);
            if (feat && !batchFeaturedArtists(matchText).length) {
                return { title: feat[1], matchText: matchText + ' feat. ' + feat[2] };
            }
            return { title: dash[1].trim(), matchText };
        }
        const whole = { title: value, matchText: '' };
        if (!songs || !/\s/.test(value)) return whole;
        // 普通空格也可能是歌名的一部分。完整标题优先，不把括号里的歌手当作标题。
        const valid = songs.filter(song => song?.id && song.name);
        const key = value.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ');
        if (valid.some(song => song.name.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ') === key)) return whole;
        // 兼容“歌名 歌手”，从最长歌名开始，同时核对返回的标题和歌手。
        for (const space of [...value.matchAll(/\s+/g)].reverse()) {
            const title = value.slice(0, space.index);
            const matchText = value.slice(space.index + space[0].length);
            if (valid.some(song => batchTitleRank(song, title) && batchMatchScore(song, matchText).artistHits)) {
                return { title, matchText };
            }
        }
        // 例如「メリクリ BoA」可能只返回署名不同的同名曲，以及 BoA 的其他作品。
        // 两部分在目录中均有依据才按歌名补搜，补搜后仍核对同一首歌的署名。
        const first = value.match(/^(\S+)\s+(.+)$/);
        if (first && valid.some(song => batchTitleRank(song, first[1])) &&
                valid.some(song => batchMatchScore(song, first[2]).artistHits)) {
            return { title: first[1], matchText: first[2] };
        }
        return whole;
    }

    function batchIsAlternateVersion(songName) {
        if (/\b(?:radio\s+edit|(?:tv\s*animation|anime)\s+ver(?:sion)?|without\s+vocals?)\b/i.test(songName.normalize('NFKC'))) return true;
        return /(?:\b(?:tv|short|game|on\s*air)\s*(?:version|ver\.?|size|edit|サイズ)\b|\b(?:live|karaoke|off\s*vocal|instrumental|remix)\b|テレビサイズ|TVサイズ|ゲーム(?:版|ver)|ショート(?:バージョン|ver)|オルゴール|カラオケ|伴奏|八音盒|纯音乐|双声道版|Originally\s+Performed\s+By)/i.test(songName.normalize('NFKC'));
    }

    function batchSearchTerms(title, matchText) {
        const searches = [title];
        // 书名括号在部分索引中会切断关键词。保留括号内的字，补查后仍核对完整歌名。
        const unwrapped = title.replace(/[<＜]([^<>＜＞]+)[>＞]/g, '$1');
        if (unwrapped !== title) searches.push(unwrapped);
        const artists = batchArtistParts(matchText);
        if (artists.length) {
            const suffix = title.split(/[／/]/).pop().trim();
            if (suffix !== title && batchNormalizeArtist(suffix).length >= 3) {
                searches.push(suffix + ' ' + artists[0]);
            }
            const guests = batchFeaturedArtists(matchText);
            if (guests.length) searches.push(title + ' ' + guests.join(' '));
            searches.push(title + ' ' + artists.join(' '));
            if (artists.length > 1) searches.push(title + ' ' + artists[0]);
        }
        return [...new Set(searches)].slice(0, 3);
    }

    function batchCreateAss(song) {
        const title = batchAssEscape(song.name || '网易云音乐歌词').replace(/[\r\n]/g, ' ');
        const artist = batchAssEscape(song.artists || '未知');
        const events = song.timedLyrics.map((line, index) => {
            const next = song.timedLyrics[index + 1];
            const endMs = line.endMs ?? (next && next.startMs > line.startMs ? next.startMs : line.startMs + 5000);
            return `Dialogue: 0,${batchAssTime(line.startMs)},${batchAssTime(endMs)},日文-左上,,0,0,0,,${batchAssEscape(line.text)}`;
        }).join('\n');
        return `[Script Info]\nTitle: ${title}\n; Artist: ${artist}\nPlayResX: 1920\nPlayResY: 1080\nScriptType: v4.00+\nWrapStyle: 0\nScaledBorderAndShadow: yes\nYCbCr Matrix: TV.709\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: 日文-左上,思源黑体 CN Normal,60,&H00FFFFFF,&H000000FF,&H00000000,&H00000005,0,0,0,0,100,100,0,0,1,2,0,9,10,10,20,1\nStyle: 中文-底部,思源黑体 CN Normal,60,&H00FFFFFF,&H000000FF,&H00000000,&H00000005,0,0,0,0,100,100,0,0,1,2,0,2,10,10,20,1\nStyle: 双语-换行,思源黑体 CN Normal,60,&H00FFFFFF,&H000000FF,&H00000000,&H00000005,0,0,0,0,100,100,0,0,1,2,0,2,10,10,20,1\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n${events}\n`;
    }

    function batchCrc32(bytes) {
        let crc = 0xffffffff;
        for (const byte of bytes) {
            crc ^= byte;
            for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
        }
        return (crc ^ 0xffffffff) >>> 0;
    }

    function batchU16(value) { return [value & 0xff, (value >>> 8) & 0xff]; }
    function batchU32(value) { return [value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff]; }
    function batchZipBlob(files) {
        const encoder = new TextEncoder();
        const chunks = [];
        const central = [];
        let offset = 0;
        files.forEach(file => {
            const name = encoder.encode(file.name);
            const data = encoder.encode(file.content);
            const crc = batchCrc32(data);
            const local = new Uint8Array([
                ...batchU32(0x04034b50), ...batchU16(20), ...batchU16(0x800), ...batchU16(0),
                ...batchU16(0), ...batchU16(0), ...batchU32(crc), ...batchU32(data.length), ...batchU32(data.length),
                ...batchU16(name.length), ...batchU16(0), ...name, ...data
            ]);
            chunks.push(local);
            central.push(new Uint8Array([
                ...batchU32(0x02014b50), ...batchU16(20), ...batchU16(20), ...batchU16(0x800), ...batchU16(0),
                ...batchU16(0), ...batchU16(0), ...batchU32(crc), ...batchU32(data.length), ...batchU32(data.length),
                ...batchU16(name.length), ...batchU16(0), ...batchU16(0), ...batchU16(0), ...batchU16(0), ...batchU32(0), ...batchU32(offset), ...name
            ]));
            offset += local.length;
        });
        const centralOffset = offset;
        central.forEach(chunk => { chunks.push(chunk); offset += chunk.length; });
        chunks.push(new Uint8Array([
            ...batchU32(0x06054b50), ...batchU16(0), ...batchU16(0), ...batchU16(files.length), ...batchU16(files.length),
            ...batchU32(offset - centralOffset), ...batchU32(centralOffset), ...batchU16(0)
        ]));
        return new Blob(chunks, { type: 'application/zip' });
    }

    function batchDownloadBlob(blob, filename) {
        const fallback = document.getElementById('netease-batch-download-fallback');
        if (fallback) fallback.replaceChildren();
        batchLog(`开始下载：${filename}（${blob.size} bytes）`);
        Utils.showToast(`正在下载：${filename}`);
        const showFallbackLink = reason => {
            const url = URL.createObjectURL(blob);
            if (fallback) {
                const link = document.createElement('a');
                fallback.hidden = false;
                link.onclick = e => e.stopPropagation();
                link.href = url;
                link.download = filename;
                link.textContent = `手动下载：${filename}`;
                link.style.cssText = 'display:block;padding:8px 0;color:#1677ff;word-break:break-all;';
                fallback.replaceChildren(link);
            }
            batchLog(`下载失败：${filename}；${reason}；已显示手动下载链接`);
            Utils.showToast(`下载失败：${reason}，请点面板中的手动下载链接`, 'error');
            setTimeout(() => URL.revokeObjectURL(url), 10 * 60 * 1000);
        };
        try {
            GM_download({
                url: blob,
                name: filename,
                saveAs: false,
                onload: () => {
                    batchLog(`下载完成：${filename}`);
                    Utils.showToast(`下载完成：${filename}`);
                },
                onerror: error => showFallbackLink(error?.details || error?.error || '下载管理器返回错误'),
                ontimeout: () => showFallbackLink('下载超时')
            });
        } catch (error) {
            showFallbackLink(error.message || '无法启动下载管理器');
        }
    }

    async function batchArtistSongs(name, cache) {
        if (cache.has(name)) return cache.get(name);
        const response = await batchRetry405(() => batchRequestJsonPost('https://music.163.com/api/cloudsearch/pc', {
            s: name, type: 100, offset: 0, limit: 5, csrf_token: ''
        }), `查找歌手「${name}」`);
        const key = name.normalize('NFKC').toLowerCase();
        const exact = (response.result?.artists || []).filter(artist =>
            artist.id && artist.name?.normalize('NFKC').toLowerCase() === key);
        let songs = [];
        if (exact.length === 1) {
            const catalog = await batchRetry405(() => batchRequestJson(
                'https://music.163.com/api/v1/artist/' + exact[0].id, {}, '歌手曲目接口'
            ), `查询歌手曲目「${name}」`);
            if (!Array.isArray(catalog.hotSongs)) throw new Error(`歌手「${name}」的曲目列表缺失`);
            songs = catalog.hotSongs;
        } else {
            batchLog(`歌手「${name}」精确匹配 ${exact.length} 位，跳过歌手曲目补查`);
        }
        cache.set(name, songs);
        return songs;
    }

    async function batchFetchCandidate(song) {
        const artists = batchArtistNames(song);
        const label = `${song.name} - ${artists}`;
        const data = await batchRetry405(() => batchRequestJson('https://music.163.com/api/song/lyric', {
            id: song.id, lv: 1, kv: 1, tv: -1
        }), `歌词接口 ${label}`);
        const parsed = batchReadLyricResponse(data, song);
        if (!parsed.timedLyrics?.length) return { reason: parsed.reason };
        if (parsed.source !== 'LRC') batchLog(`采用${parsed.source}：${label}`);
        const result = { id: song.id, name: song.name, artists, timedLyrics: parsed.timedLyrics, hasTimestamps: parsed.hasTimestamps };
        result.ass = batchCreateAss(result);
        return result;
    }

    async function batchFetchFirstSong(query, artistCache = new Map()) {
        let { title, matchText } = batchParseSearchInput(query);
        batchLog(`开始搜索关键词：${query}`);
        const seen = new Set();
        const alternatives = new Map();
        const skips = new Map();
        let total = 0;
        let versions = 0;
        let checked = 0;
        let firstPlain;
        let requestError;
        const searches = batchSearchTerms(title, matchText);
        // 补查限流时保留前面已收到的候选，便于手动选用。
        const preserveChoices = error => {
            error.searchTitle = title;
            error.alternatives = [...alternatives.values()].filter(song => !seen.has(String(song.id)));
            throw error;
        };
        for (let i = 0; i <= searches.length; i++) {
            const term = searches[i];
            const byArtist = i === searches.length;
            let songs;
            if (byArtist) {
                if (checked || batchArtistParts(matchText).length !== 1) break;
                batchLog(`按歌手补查「${matchText}」的热门曲目`);
                songs = await batchArtistSongs(matchText, artistCache).catch(preserveChoices);
            } else {
                const response = await batchRetry405(() => batchRequestJsonPost('https://music.163.com/api/cloudsearch/pc', {
                    s: term, type: 1, offset: 0, limit: 60, csrf_token: ''
                }), `搜索「${term}」`).catch(preserveChoices);
                songs = response.result?.songs || [];
                if (i === 0 && !matchText && /\s/.test(title)) {
                    const resolved = batchParseSearchInput(query, songs);
                    if (resolved.matchText) {
                        ({ title, matchText } = resolved);
                        batchLog(`按候选署名识别歌名「${title}」，歌手「${matchText}」`);
                        searches.push(...batchSearchTerms(title, matchText).filter(term => term !== searches[0]));
                    }
                }
            }
            total += songs.length;
            const fresh = [];
            for (const song of songs) {
                if (!song?.id || !song.name || seen.has(String(song.id))) continue;
                if (!batchTitleRank(song, title)) continue;
                if (batchIsAlternateVersion(song.name)) { versions++; continue; }
                fresh.push(song);
            }
            const ranked = batchRankMatchingSongs(fresh, title, matchText);
            const source = byArtist ? `歌手曲目「${matchText}」` : `搜索「${term}」`;
            batchLog(`${source}返回 ${songs.length} 条，同名可选 ${fresh.length} 条，符合条件 ${ranked.length} 条`);
            for (const song of fresh) {
                if (!ranked.some(item => item.song === song)) alternatives.set(String(song.id), song);
            }
            if (ranked.length) {
                batchLog('搜索候选：' + ranked.slice(0, 10).map(({ song }) => song.name + ' - ' + batchArtistNames(song)).join('；'));
            } else {
                const sample = (fresh.length ? fresh : songs).slice(0, 5);
                if (sample.length) batchLog('搜索结果：' + sample.map(song => song.name + ' - ' + batchArtistNames(song)).join('；'));
            }
            for (const { song, artistHits, total: parts } of ranked) {
                const id = String(song.id);
                if (seen.has(id)) continue;
                seen.add(id);
                const artists = batchArtistNames(song);
                const label = `${song.name} - ${artists}`;
                checked++;
                const seconds = Math.round((song.dt || song.duration || 0) / 1000);
                const duration = seconds ? `，${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : '';
                batchLog(`检查候选 ${checked}：${label}（ID ${id}${duration}）${parts ? '，歌手匹配 ' + artistHits + '/' + parts : ''}`);
                let result;
                try {
                    result = await batchFetchCandidate(song);
                } catch (error) {
                    batchLog(`候选请求失败：${label}，${error.message}`);
                    error.searchTitle = title;
                    if (error.status === 405) {
                        if (!firstPlain) preserveChoices(error);
                        break;
                    }
                    requestError = error;
                    continue;
                }
                if (result.reason) {
                    skips.set(result.reason, (skips.get(result.reason) || 0) + 1);
                    batchLog(`跳过：${label}，${result.reason}`);
                    continue;
                }
                if (!result.hasTimestamps) {
                    firstPlain ??= result;
                    batchLog(`保留无时间戳候选，继续比较：${label}`);
                    continue;
                }
                batchLog(`成功：${label}`);
                return result;
            }
            if (firstPlain) break;
        }
        if (firstPlain) {
            batchLog(`成功：${firstPlain.name} - ${firstPlain.artists}（无原始时间戳，每句 3 秒）`);
            return firstPlain;
        }
        const remaining = [...alternatives.values()].filter(song => !seen.has(String(song.id)));
        if (requestError) {
            requestError.alternatives = remaining;
            throw requestError;
        }
        const guests = batchFeaturedArtists(matchText);
        const reasons = [...skips].map(([reason, count]) => `${reason} × ${count}`).join('，');
        const reason = checked ? `已检查 ${checked} 首，${reasons}`
            : !total ? '搜索未返回曲目'
            : alternatives.size && batchArtistRoster(matchText).length > 1 ? '同名候选未匹配全部指定成员，请核对演唱版本'
            : alternatives.size && guests.length ? `同名候选未同时匹配主署名和演唱者「${matchText}」，或为翻唱版`
            : alternatives.size ? `同名候选与指定歌手「${matchText}」或版本不符`
            : versions ? `仅找到其他版本或其他歌名，已排除 ${versions} 条版本结果`
            : `未找到匹配歌名「${title}」的结果`;
        const error = new Error(reason);
        error.searchTitle = title;
        error.alternatives = remaining;
        throw error;
    }

    async function batchWriteClipboard(text) {
        // 剪贴板 Promise 或脚本管理器回调完成后才报告成功。旧版接口可能直接返回 undefined。
        const write = async () => {
            try {
                if (navigator.clipboard?.writeText) {
                    await navigator.clipboard.writeText(text);
                    return 'Clipboard API';
                }
            } catch (error) {
                if (typeof GM_setClipboard !== 'function') throw error;
            }
            if (typeof GM_setClipboard !== 'function') throw new Error('浏览器不允许访问剪贴板');
            await new Promise((resolve, reject) => {
                const result = GM_setClipboard(text, 'text', () => resolve());
                if (result?.then) result.then(resolve, reject);
            });
            return 'GM_setClipboard';
        };
        let timer;
        try {
            const deadline = new Promise((_, reject) => {
                timer = setTimeout(() => reject(new Error('等待剪贴板确认超时')), 8000);
            });
            return await Promise.race([write(), deadline]);
        } finally {
            clearTimeout(timer);
        }
    }

    function batchAssFiles(results) {
        const counts = new Map();
        return results.map(item => {
            const title = (item.name + ' - ' + item.artists).replace(/[\\/:*?"<>|]/g, '_').slice(0, 110);
            const stem = (title || '歌词') + ' [' + item.id + ']';
            const key = stem.toLowerCase();
            const n = (counts.get(key) || 0) + 1;
            counts.set(key, n);
            return { name: stem + (n > 1 ? ' (' + n + ')' : '') + '.ass', content: item.ass };
        });
    }

    function batchFormatRetryQueries(results) {
        return [...new Set(results.filter(item => item.error).map(item => item.query.trim()).filter(Boolean))]
            .join('\n');
    }

    function batchGoogleLyricsUrl(query) {
        // 空格分隔的署名已包含在原词中，不再追加候选歌手。
        const { title, matchText } = batchParseSearchInput(query);
        const keywords = [title, matchText, '歌词'].filter(Boolean).join(' ');
        return 'https://www.google.com/search?q=' + encodeURIComponent(keywords);
    }

    function createBatchLyricPanel() {
        if (document.getElementById('netease-batch-lyric-button')) return;
        const button = document.createElement('button');
        button.id = 'netease-batch-lyric-button';
        button.textContent = '🎵 批量搜索歌词';
        button.style.cssText = 'position:fixed;top:62px;right:20px;z-index:9999998;padding:9px 14px;border:0;border-radius:5px;background:#722ed1;color:#fff;cursor:pointer;font-size:14px;';
        button.onclick = () => {
            let panel = document.getElementById('netease-batch-lyric-panel');
            if (panel) { panel.hidden = !panel.hidden; return; }
            panel = document.createElement('div');
            panel.id = 'netease-batch-lyric-panel';
            const style = document.createElement('style');
            style.textContent = `
                & {position:fixed;top:min(108px,12vh);right:16px;z-index:10000000;width:min(1100px,100vw - 32px);
                   height:min(850px,86vh);box-sizing:border-box;background:white;color:#202839;padding:18px;
                   border-radius:14px;box-shadow:0 10px 56px #07163144;font:14px/1.5 system-ui,sans-serif;overflow:auto;text-align:left}
                &:not([hidden]) {display:flex;flex-direction:column;gap:10px}
                & [hidden] {display:none!important}
                & * {box-sizing:border-box;overflow-wrap:anywhere}
                & button,& input,& textarea {border:1px solid #ccd4df;color:#203149;background:white;border-radius:7px;
                    font:inherit;padding:7px 12px;min-height:36px;box-sizing:border-box}
                & button,& summary {cursor:pointer;font-weight:600}
                & button:hover:not(:disabled) {background:#ebf3ff;color:#1446a3;border-color:#779be4}
                & button:disabled {background:#f4f5f7;color:#959fad;border-color:#e5e8ed;cursor:not-allowed}
                & .nl-primary:not(:disabled) {background:#1854c5;color:white;border-color:#1854c5}
                & .nl-head,& .nl-tools,& .nl-row {display:flex;align-items:center;gap:8px;flex-wrap:wrap}
                & .nl-head {justify-content:space-between}
                & .nl-head strong {font-size:19px}
                & small,& summary {font-size:13px;color:#546479}
                & a {color:#174fae;text-decoration:none;cursor:pointer}
                & a:hover {text-decoration:underline}
                & textarea {width:100%;resize:vertical;display:block;margin-top:6px}
                & .nl-notice {background:#ecf8f2;color:#096242;border-radius:7px;padding:8px 12px}
                & .nl-notice:empty {display:none}
                & .nl-error {color:#b31729}
                & .nl-notice.nl-error {background:#fff0ee}
                & .nl-tabs {display:flex;gap:8px;flex-wrap:wrap;border-bottom:1px solid #e3e7ed;padding-bottom:8px}
                & .nl-tabs button {border-color:transparent}
                & button[aria-pressed=true] {color:#1149a2;background:#eaf2ff;border-color:#c5dafc}
                & .nl-space {flex:1;min-width:0}
                & .nl-pane {flex:1;min-height:210px;overflow:auto}
                & #netease-batch-choices {display:grid;grid-template-columns:30% 1fr;gap:14px;overflow:hidden}
                & #netease-batch-list {overflow:auto;padding-right:6px;border-right:1px solid #e3e7ed}
                & #netease-batch-request small {flex-basis:100%}
                & #netease-batch-list button {width:100%;text-align:left;margin-bottom:6px;padding:10px}
                & .nl-detail {display:flex;flex-direction:column;min-width:0;min-height:0;gap:8px}
                & .nl-detail input {width:100%}
                & #netease-batch-options {overflow:auto;min-height:0;flex:1}
                & .nl-row {padding:11px 6px;border-bottom:1px solid #e3e7ed}
                & .nl-row:hover {background:#f8faff}
                & .nl-row .nl-space {flex:1 1 180px}
                & .nl-row b {display:block;font-size:15px;margin-bottom:3px}
                & .nl-tag {font-size:12px;color:#875316;background:#fff1d9;padding:2px 6px;border-radius:4px}
                & #netease-batch-log-content {margin:0;background:#f5f7fb;white-space:pre-wrap;font:13px/1.65 monospace;padding:10px}
                @media (max-width:740px) {
                    & {right:6px;width:calc(100vw - 12px);padding:10px;gap:6px;top:8px;height:calc(100vh - 16px)}
                    & button {padding:6px 8px;font-size:13px}
                    & #netease-batch-choices {grid-template-columns:1fr;grid-template-rows:auto minmax(220px,1fr);gap:6px;min-height:325px}
                    & #netease-batch-list {display:flex;gap:5px;max-height:82px;border:0}
                    & #netease-batch-list button {min-width:170px;overflow:auto;padding:6px}
                }
            `.replaceAll('&', '#' + panel.id);
            panel.innerHTML = `
                <div class="nl-head"><strong>批量搜索歌词 <small id="netease-batch-version"></small></strong><button id="netease-batch-close">收起面板</button></div>
                <details open><summary>搜索词 · 每行一个完整歌名，可含空格。指定歌手请用「歌名 - 歌手」。</summary>
                    <textarea id="netease-batch-input" rows="5" placeholder="生日快乐&#10;老鼠爱大米"></textarea></details>
                <div class="nl-tools">
                    <button id="netease-batch-run" class="nl-primary">开始获取</button><button id="netease-batch-pause" disabled>暂停</button>
                    <button id="netease-batch-download-ass" disabled>下载 ASS</button><button id="netease-batch-copy-ass" title="复制全部已获取的 ASS 正文" disabled>复制</button>
                    <button id="netease-batch-copy-skipped" disabled>复制重试关键词</button>
                    <button id="netease-batch-view-log">查看日志</button><button id="netease-batch-copy-log">复制日志</button>
                </div>
                <div id="netease-batch-feedback" role="status" class="nl-notice"></div>
                <div id="netease-batch-manual" hidden><textarea rows="3" readonly aria-label="手动复制内容"></textarea>
                    <button>收起手动复制</button></div>
                <div id="netease-batch-download-fallback" hidden></div>
                <div id="netease-batch-status">输入搜索词后开始，处理期间可随时复制或下载已获取的结果。</div>
                <div class="nl-tabs">
                    <button data-view="choices"></button><button data-view="errors" class="nl-error"></button>
                    <button data-view="song-links"></button><span class="nl-space"></span><small id="netease-batch-count"></small>
                </div>
                <div id="netease-batch-choices" class="nl-pane">
                    <div id="netease-batch-list"></div>
                    <div class="nl-detail">
                        <div id="netease-batch-request" class="nl-head"></div>
                        <input type="search" id="netease-batch-filter" placeholder="筛选歌名、歌手、专辑或 ID" aria-label="筛选候选">
                        <div id="netease-batch-options"></div>
                    </div>
                </div>
                <div id="netease-batch-errors" class="nl-pane" hidden></div>
                <div id="netease-batch-song-links" class="nl-pane" hidden></div>
                <div id="netease-batch-log-content" class="nl-pane" hidden></div>`;
            panel.appendChild(style);
            document.body.appendChild(panel);
            const get = key => panel.querySelector('#netease-batch-' + key);
            const run = get('run'), pause = get('pause'), status = get('status');
            const downloadAss = get('download-ass'), copyAss = get('copy-ass'), copySkipped = get('copy-skipped');
            const viewLog = get('view-log'), copyLog = get('copy-log'), logContent = get('log-content');
            const errors = get('errors'), songLinks = get('song-links'), list = get('list'), options = get('options');
            const filter = get('filter'), request = get('request'), feedback = get('feedback'), manual = get('manual');
            const tabs = [...panel.querySelectorAll('[data-view]')];
            const inputBox = panel.querySelector('details');
            get('version').textContent = 'v' + GM_info.script.version;
            get('close').onclick = () => { panel.hidden = true; };
            manual.querySelector('button').onclick = () => { manual.hidden = true; manual.querySelector('textarea').value = ''; };
            const element = (tag, text = '', cls = '') => {
                const el = document.createElement(tag);
                el.textContent = text;
                el.className = cls;
                return el;
            };
            const link = (text, href) => {
                const el = element('a', text);
                el.href = href;
                el.target = '_blank';
                el.rel = 'noopener noreferrer';
                el.onclick = event => event.stopPropagation();
                return el;
            };
            const google = item => link('Google 搜歌词', batchGoogleLyricsUrl(item.query));
            const detail = (song, name) => link(name, 'https://music.163.com/#/song?id=' + encodeURIComponent(song.id));
            let batchResults = [], selected = null, view = 'choices', copying = false;
            let pauseRequested = false, resumeBatch = null;
            const pending = new Set();
            const rows = new Map();
            const showView = key => {
                view = key;
                for (const tab of tabs) {
                    const active = tab.dataset.view === key;
                    tab.setAttribute('aria-pressed', String(active));
                    get(tab.dataset.view).hidden = !active;
                }
                logContent.hidden = key !== 'log';
                viewLog.textContent = logContent.hidden ? '查看日志' : '收起日志';
                if (!logContent.hidden) {
                    logContent.replaceChildren();
                    for (const line of batchLogs) batchAppendLog(logContent, line);
                    logContent.scrollTop = logContent.scrollHeight;
                }
            };
            for (const tab of tabs) tab.onclick = () => showView(tab.dataset.view);
            let previousView;
            viewLog.onclick = () => {
                if (view !== 'log') { previousView = view; showView('log'); }
                else showView(previousView);
            };
            const choose = async (item, song, label) => {
                const index = batchResults.indexOf(item);
                if (index < 0 || pending.has(item)) return;
                const action = `第 ${index + 1} 首「${item.query}」选用 ${label}（ID ${song.id}）`;
                pending.add(item);
                item.trying = song.id;
                batchLog(action);
                renderOptions();
                try {
                    const result = await batchFetchCandidate(song);
                    if (batchResults[index] !== item) return;
                    if (!result.ass) throw new Error(result.reason || '未获取到歌词');
                    batchResults[index] = { query: item.query, ...result, manual: true, original: item };
                    updatePartialActions(batchResults, index);
                    if (view === 'choices' && !list.childElementCount) showView(errors.childElementCount ? 'errors' : 'song-links');
                    const count = batchResults.filter(entry => entry.ass).length;
                    batchLog(`${action}成功，当前成功 ${count} 首，未获取 ${batchResults.length - count} 首`);
                    Utils.showToast('已选用：' + label);
                } catch (error) {
                    if (batchResults[index] !== item) return;
                    item.failures ??= new Map();
                    item.failures.set(song.id, error.message);
                    batchLog(action + '失败：' + error.message);
                } finally {
                    pending.delete(item);
                    delete item.trying;
                    if (item === selected) renderOptions();
                }
            };
            const renderOptions = () => {
                const item = selected;
                const top = options.scrollTop;
                options.replaceChildren();
                if (!item) return;
                const term = filter.value.trim().toLowerCase();
                const credit = batchParseSearchInput(item.query).matchText;
                for (const song of item.alternatives) {
                    const artists = batchArtistNames(song);
                    const album = song.al?.name || song.album?.name || '';
                    const label = song.name + ' - ' + artists;
                    if (![label, album, String(song.id)].some(text => text.toLowerCase().includes(term))) continue;
                    const row = element('div', '', 'nl-row');
                    const info = element('div', '', 'nl-space');
                    const title = element('b');
                    title.append(detail(song, label));
                    const seconds = Math.round((song.dt || song.duration || 0) / 1000);
                    const duration = seconds ? Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0') : '';
                    info.append(title, element('small', [album, duration, 'ID ' + song.id].filter(Boolean).join(' · ')));
                    const error = item.failures?.get(song.id);
                    if (error) info.append(element('div', error + '，可换一首或重试', 'nl-error'));
                    row.append(info);
                    if (credit) {
                        const score = batchMatchScore(song, credit);
                        if (!score.artistHits || !score.guestMatch) row.append(element('span', '署名不符', 'nl-tag'));
                    }
                    if (batchCover(song.name)) row.append(element('span', '翻唱 / 混音', 'nl-tag'));
                    const pick = element('button', item.trying === song.id ? '获取中…' : error ? '重试' : '选用', 'nl-primary');
                    pick.disabled = pending.has(item);
                    pick.onclick = () => choose(item, song, label);
                    row.append(pick);
                    options.append(row);
                }
                if (!options.childElementCount) options.textContent = '没有符合筛选的版本，请修改筛选词。';
                options.scrollTop = top;
            };
            filter.oninput = () => { options.scrollTop = 0; renderOptions(); };
            const selectItem = item => {
                selected = item;
                filter.hidden = !item;
                filter.value = '';
                options.scrollTop = 0;
                request.replaceChildren();
                for (const entry of rows.values()) entry.choice?.setAttribute('aria-pressed', String(entry.item === item));
                if (item) {
                    const title = element('strong', item.query + ' · ' + item.alternatives.length + ' 个版本', 'nl-space');
                    request.append(title, google(item));
                    if (!item.requestError) request.append(element('small', item.error));
                    rows.get(batchResults.indexOf(item))?.choice?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                } else {
                    request.textContent = '暂无待选歌曲。需要手选时，在这里核对歌手和专辑，点「选用」加入结果。';
                }
                renderOptions();
            };
            const updateCounts = () => {
                const count = batchResults.filter(item => item.ass).length;
                const missed = batchResults.length - count;
                downloadAss.disabled = !count;
                downloadAss.textContent = count > 1 ? '下载 ASS 压缩包' : '下载 ASS';
                copyAss.disabled = !count || copying;
                copySkipped.disabled = !missed || copying;
                copyLog.disabled = copying;
                tabs[0].textContent = '待选 ' + list.childElementCount;
                tabs[1].textContent = '报错 ' + errors.childElementCount;
                tabs[2].textContent = '成功 ' + count;
                get('count').textContent = `已处理 ${batchResults.length} · 未获取 ${missed}`;
            };
            // 只替换发生变化的一行。新结果抵达时不打断正在浏览的候选和筛选条件。
            const updatePartialActions = (results, index = results.length - 1) => {
                const item = results[index];
                const previous = rows.get(index);
                const entry = { item };
                rows.set(index, entry);
                const place = (parent, key, el) => {
                    entry[key] = el;
                    if (previous?.[key]) previous[key].replaceWith(el);
                    else if (!previous) parent.append(el);
                    else {
                        const next = [...parent.children].find(node => Number(node.dataset.index) > index);
                        parent.insertBefore(el, next || null);
                    }
                    el.dataset.index = index;
                };
                const label = (index + 1) + '. ' + item.query;
                if (item.ass) {
                    const row = element('div', '', 'nl-row');
                    const title = detail(item, item.name + ' - ' + item.artists);
                    title.className = 'nl-space';
                    row.append(element('small', (index + 1) + '.'), title);
                    if (item.manual) {
                        const info = element('div', '', 'nl-space');
                        info.append(title, element('div', '手动选用 · 原词 ' + item.query));
                        row.append(info);
                        const undo = element('button', '撤销选用');
                        undo.onclick = () => {
                            if (batchResults[index] !== item) return;
                            batchResults[index] = item.original;
                            updatePartialActions(batchResults, index);
                            showView('choices');
                            selectItem(item.original);
                            batchLog(`第 ${index + 1} 首「${item.query}」撤销选用，已移回待选`);
                        };
                        row.append(undo);
                    }
                    if (!item.hasTimestamps) row.append(element('span', '估算时间', 'nl-tag'));
                    place(songLinks, 'result', row);
                } else {
                    if (item.alternatives?.length) {
                        const { title, matchText: credit } = batchParseSearchInput(item.query);
                        const ranked = item.alternatives.map(song => ({
                            song, hits: batchMatchScore(song, credit).artistHits, cover: batchCover(song.name),
                            rank: batchTitleRank(song, item.searchTitle || title)
                        }));
                        ranked.sort((a, b) => b.hits - a.hits || Number(a.cover) - Number(b.cover) || b.rank - a.rank);
                        item.alternatives = ranked.map(option => option.song);
                        const choice = element('button', label);
                        choice.append(element('div', item.alternatives.length + ' 个版本'));
                        choice.onclick = () => selectItem(item);
                        place(list, 'choice', choice);
                    }
                    if (!entry.choice || item.requestError) {
                        const row = element('div', '', 'nl-row');
                        const info = element('div', '', 'nl-space');
                        info.append(element('b', label), element('div', item.error, 'nl-error'));
                        row.append(info, google(item));
                        place(errors, 'error', row);
                    }
                }
                for (const key of ['choice', 'error', 'result']) if (!entry[key]) previous?.[key]?.remove();
                if (!selected || selected === previous?.item) {
                    const next = list.firstElementChild;
                    if (next || selected) selectItem(next ? results[Number(next.dataset.index)] : null);
                }
                updateCounts();
            };
            const resetUi = () => {
                get('download-fallback').replaceChildren();
                get('download-fallback').hidden = true;
                rows.clear();
                list.replaceChildren();
                errors.replaceChildren();
                songLinks.replaceChildren();
                logContent.replaceChildren();
                inputBox.open = false;
                selectItem(null);
                showView('choices');
                updateCounts();
            };
            selectItem(null);
            showView('choices');
            updateCounts();
            const failedQuery = (query, error, prior) => ({
                query, error: error.message, is405: error.status === 405,
                searchTitle: error.searchTitle || prior?.searchTitle,
                alternatives: error.alternatives?.length ? error.alternatives : prior?.alternatives,
                requestError: error.status !== undefined || /网络|超时|响应|请求/.test(error.message)
            });
            run.onclick = async () => {
                const queries = panel.querySelector('#netease-batch-input').value.split(/\r?\n/).map(value => value.trim()).filter(Boolean);
                if (!queries.length) return Utils.showToast('请先输入搜索词', 'error');
                batchResults = [];
                resetUi();
                batchLogs.length = 0;
                batchHeader.forEach(batchLog);
                if (!copying) { feedback.textContent = ''; manual.hidden = true; }
                run.disabled = true; pause.disabled = false; pause.textContent = '暂停'; pauseRequested = false;
                run.textContent = '处理中…';
                run.title = '本批任务运行中，暂停后仍可复制或下载已完成结果';
                batchLog(`开始批量任务，共 ${queries.length} 个关键词`);
                const results = batchResults;
                const artistCache = new Map();
                const successes = new Map();
                const fetchQuery = async query => {
                    const { title, matchText } = batchParseSearchInput(query);
                    const credit = matchText.replace(/\bfeat(?:uring)?\b\.?\s*/gi, 'feat. ').replace(/\s*[,、]\s*/g, '、');
                    const key = JSON.stringify([title.normalize('NFKC'), credit]);
                    if (successes.has(key)) {
                        const result = successes.get(key);
                        batchLog(`复用本批成功结果：${query} → ${result.name} - ${result.artists}（ID ${result.id}）`);
                        return { query, ...result };
                    }
                    const result = await batchFetchFirstSong(query, artistCache);
                    successes.set(key, result);
                    return { query, ...result };
                };
                for (let index = 0; index < queries.length; index += 1) {
                    status.textContent = `正在获取 ${index + 1}/${queries.length}：${queries[index]}`;
                    batchLog(`处理 ${index + 1}/${queries.length}：${queries[index]}`);
                    try { results.push(await fetchQuery(queries[index])); }
                    catch (error) {
                        batchLog(`关键词失败：${queries[index]}；${error.message}`);
                        results.push(failedQuery(queries[index], error));
                    }
                    updatePartialActions(results);
                    status.textContent = `已处理 ${index + 1}/${queries.length}：成功 ${results.filter(item => item.ass).length} 首，失败 ${results.filter(item => item.error).length} 首`;
                    if (pauseRequested && index < queries.length - 1) {
                        status.textContent = `已暂停，完成 ${index + 1}/${queries.length}。已完成结果可复制或下载。`;
                        run.textContent = '本批已暂停';
                        batchLog(`任务暂停，进度 ${index + 1}/${queries.length}`);
                        await new Promise(resolve => { resumeBatch = resolve; });
                        resumeBatch = null;
                        pauseRequested = false;
                        batchLog(`任务继续，从 ${index + 2}/${queries.length} 开始`);
                        run.textContent = '处理中…';
                    }
                }
                const retry405Indices = results.reduce((indices, item, index) => {
                    if (item.error && item.is405) indices.push(index);
                    return indices;
                }, []);
                if (retry405Indices.length) {
                    batchLog(`首轮处理完成，准备重试 ${retry405Indices.length} 个 405 关键词`);
                    for (let retryIndex = 0; retryIndex < retry405Indices.length; retryIndex += 1) {
                        if (pauseRequested) {
                            status.textContent = `已暂停，首轮完成；待重试 405：${retry405Indices.length - retryIndex} 首。已完成结果可复制或下载。`;
                            run.textContent = '本批已暂停';
                            batchLog(`405 重试暂停，剩余 ${retry405Indices.length - retryIndex} 首`);
                            await new Promise(resolve => { resumeBatch = resolve; });
                            resumeBatch = null;
                            pauseRequested = false;
                            batchLog('继续处理待重试的 405 关键词');
                            run.textContent = '处理中…';
                        }
                        const resultIndex = retry405Indices[retryIndex];
                        const prior = results[resultIndex];
                        if (!prior.is405 || pending.has(prior)) continue;
                        const query = queries[resultIndex];
                        status.textContent = `重试 405 ${retryIndex + 1}/${retry405Indices.length}：${query}`;
                        batchLog(`405 延后重试 ${retryIndex + 1}/${retry405Indices.length}：${query}`);
                        try {
                            const resolved = await fetchQuery(query);
                            if (results[resultIndex] !== prior || pending.has(prior)) continue;
                            results[resultIndex] = resolved;
                            batchLog(`405 延后重试成功：${query}`);
                        } catch (error) {
                            if (results[resultIndex] !== prior || pending.has(prior)) continue;
                            results[resultIndex] = failedQuery(query, error, prior);
                            batchLog(`405 延后重试仍失败：${query}；${error.message}`);
                        }
                        updatePartialActions(results, resultIndex);
                        status.textContent = `已重试 405 ${retryIndex + 1}/${retry405Indices.length}：成功 ${results.filter(item => item.ass).length} 首，失败 ${results.filter(item => item.error).length} 首`;
                    }
                }
                if (retry405Indices.length) {
                    const retried = retry405Indices.map(index => results[index]);
                    const recovered = retried.filter(item => item.ass).length;
                    const limited = retried.filter(item => item.is405).length;
                    batchLog(`405 汇总：${retried.length} 首进入延后重试，已获取 ${recovered} 首，仍报 405 共 ${limited} 首，其他未获取 ${retried.length - recovered - limited} 首`);
                }
                batchLog(`批量任务结束：成功 ${results.filter(item => item.ass).length} 首，未获取 ${results.filter(item => item.error).length} 首`);
                status.textContent = '本批已完成 · ' + queries.length + ' 首';
                if (view === 'choices' && !list.childElementCount) showView(errors.childElementCount ? 'errors' : 'song-links');
                run.disabled = false; run.textContent = '开始获取'; run.title = '';
                pause.disabled = true; pause.textContent = '暂停';
            };
            pause.onclick = () => {
                if (!pauseRequested) {
                    pauseRequested = true;
                    pause.textContent = '继续';
                    status.textContent += '\n当前歌曲完成后暂停…';
                    batchLog('收到暂停请求，将在当前歌曲处理完后暂停');
                    return;
                }
                pauseRequested = false;
                pause.textContent = '暂停';
                if (resumeBatch) resumeBatch();
            };
            const copyText = async (text, label) => {
                if (copying || !text) return;
                copying = true;
                updateCounts();
                manual.hidden = true;
                const field = manual.querySelector('textarea');
                field.value = '';
                feedback.classList.remove('nl-error');
                feedback.textContent = '正在复制 ' + label + '…';
                const batch = batchResults;
                const started = Date.now();
                const size = text.length.toLocaleString('zh-CN') + ' 字符';
                try {
                    const method = await batchWriteClipboard(text);
                    const time = new Date().toLocaleTimeString('zh-CN', { hour12: false });
                    feedback.textContent = `✓ 已复制 ${label} · ${size} · ${time}`;
                    if (batch === batchResults) batchLog(`已复制 ${label}（${size}，${method}，${Date.now() - started}ms）`);
                } catch (error) {
                    feedback.classList.add('nl-error');
                    feedback.textContent = `未确认复制 ${label}（${error.message}）。已选中下方全文，请按 Ctrl+C。`;
                    manual.hidden = false;
                    field.value = text;
                    field.focus();
                    field.select();
                    if (batch === batchResults) batchLog(`复制失败：${label}，${size}，${error.message}`);
                } finally {
                    copying = false;
                    updateCounts();
                }
            };
            copySkipped.onclick = () => {
                const text = batchFormatRetryQueries(batchResults);
                return copyText(text, text.split('\n').length + ' 个重试关键词');
            };
            copyAss.onclick = () => {
                const contents = batchResults.filter(item => item.ass).map(item => item.ass);
                const missed = batchResults.filter(item => !item.ass).map(item => item.query);
                if (missed.length) batchLog(`复制时未获取 ${missed.length} 首：${missed.join('；')}`);
                return copyText(contents.join('\n\n'), contents.length + ' 首 ASS 正文');
            };
            copyLog.onclick = () => copyText(batchLogs.join('\n'), batchLogs.length + ' 行日志');
            downloadAss.onclick = async () => {
                const validResults = batchResults.filter(item => item.ass);
                if (!validResults.length) { batchLog('下载未执行：本次没有生成 ASS'); return Utils.showToast('本次没有生成 ASS，无法下载'); }
                const files = batchAssFiles(validResults);
                if (files.length === 1) {
                    batchDownloadBlob(new Blob([files[0].content], { type: 'text/plain;charset=utf-8' }), files[0].name);
                    return;
                }
                const blob = batchZipBlob(files);
                batchDownloadBlob(blob, '网易云音乐批量歌词_ASS.zip');
            };
        };
        document.body.appendChild(button);
    }

    // ====================== 主入口 ======================
    function main() {
        initData();
        createBatchLyricPanel();

        // 添加提取按钮
        if (!document.getElementById('lyric-trigger-btn')) {
            const triggerBtn = document.createElement('button');
            triggerBtn.id = 'lyric-trigger-btn';
            triggerBtn.style.cssText = `
                ${CONSTS.UI_STYLES.BTN_BASE};
                position: fixed; top: 20px; right: 20px;
                background: linear-gradient(135deg, #1890ff 0%, #40a9ff 100%);
                z-index: 9999998;
                box-shadow: 0 2px 8px rgba(24, 144, 255, 0.3);
            `;
            triggerBtn.textContent = '📝 提取歌词';
            triggerBtn.onclick = fetchLyric;
            document.body.appendChild(triggerBtn);

            // 页面导航监听（SPA路由变化）
            let lastSongId = getSongId();
            setInterval(() => {
                const currentId = getSongId();
                if (currentId && currentId !== lastSongId) {
                    lastSongId = currentId;
                    state.currentSongId = currentId;
                    state.lyricData = { origin: {}, trans: {}, times: [] };
                }
            }, 1000);
        }
    }

    // 页面加载完成后初始化
    Utils.waitForDOMReady(main);

})();


