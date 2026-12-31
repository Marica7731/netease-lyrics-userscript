const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');

const source = readFileSync(join(__dirname, '网易云音乐歌词提取.user.js'), 'utf8');

function fixture(reply) {
    const context = {
        location: { hostname: 'music.163.com' },
        document: { getElementById: () => null },
        GM_info: { script: { version: 'test' } },
        GM_xmlhttpRequest(request) {
            const url = new URL(request.url);
            const params = request.data ? new URLSearchParams(request.data) : url.searchParams;
            const data = reply(url.pathname, Object.fromEntries(params));
            request.onload({ status: 200, responseText: JSON.stringify({ code: 200, ...data }) });
        }
    };
    vm.runInNewContext(source.replace('Utils.waitForDOMReady(main);',
        'Object.assign(globalThis, { plainSongText, cleanGeniusText, batchFetchFirstSong, batchReadLyricResponse, batchFormatRetryQueries, batchGoogleLyricsUrl, batchLogs, batchWriteClipboard, batchAssFiles });'), context);
    return context;
}

test('Genius 去掉重复题注和独立段落标签，保留正文括号、全角空格与空行', () => {
    const { cleanGeniusText } = fixture();
    const text = '[例「曲名」歌詞]\n\n[Refrain]\nfirst\n　second\n\n[Verse 2: A]\n[保留]\n\n[Pre-Chorus]\nlast';
    assert.equal(cleanGeniusText(text), 'first\n　second\n\n[保留]\n\nlast');
    assert.equal(cleanGeniusText('example [Verse 1]\n[Chorus]'), 'example [Verse 1]');
});

test('纯文本保留歌名和段落，缺歌手省略整行，空歌名不能复制', () => {
    const { plainSongText } = fixture();
    const body = 'line 1\n\n　line 2';
    assert.equal(plainSongText(' <A> ', '甲', body), '歌名：<A>\n歌手：甲\n\n' + body);
    assert.equal(plainSongText('B', '  ', body), '歌名：B\n\n' + body);
    assert.equal(plainSongText('  ', '甲', body), '');
});

test('补查尖括号曲名仍检查完整标题，简繁及德文异写仍要求联合署名', async () => {
    const terms = [];
    const api = fixture((path, params) => {
        if (!path.includes('cloudsearch')) return { lrc: { lyric: '[00:00]fixture' } };
        terms.push(params.s);
        const songs = params.s === '甲のTitle' ? [
            { id: 1, name: 'Title', ar: ['歌手'] },
            { id: 2, name: '<甲>のTitle', ar: ['歌手'] }
        ] : [
            { id: 3, name: 'weiß ~雾~', ar: ['歌手'] },
            { id: 4, name: 'weiβ ~雾~', ar: ['乙', '歌手'] }
        ];
        return { result: { songs } };
    });
    assert.equal((await api.batchFetchFirstSong('＜甲＞のTitle - 歌手')).id, 2);
    assert.deepEqual(terms, ['＜甲＞のTitle', '甲のTitle']);
    assert.equal((await api.batchFetchFirstSong('weiß 〜霧〜 - 歌手 † 乙')).id, 4);
});

test('保留完整歌名，兼容合作署名、作品注记、假名注音和重制标签', async () => {
    const cases = [
        ['Title Here - 甲 · 乙', 'Title Here', ['甲', '乙']],
        ['Title Here - 甲 [ドラマ 番組名]', 'Title Here', ['甲']],
        ['Title Here - 甲_sub', 'Title Here', ['甲']],
        ['Title Here feat. 乙 - 甲', 'Title Here', ['甲', '乙']],
        ['Title Here - 甲 feat.flower', 'Title Here', ['甲', 'v flower']],
        ['家に『テスト』 - 甲', '家(うち)に（テスト） [2022 Remaster]', ['甲']],
        ['カタカナタイトルテストー - 甲', 'カタカナタイトルテスト feat. 乙', ['甲', '乙']],
        ['Title Here - SawanoHiroyuki[nZk];mizuki', 'Title Here', ['SawanoHiroyuki[nZk]', '瑞葵(mizuki)']]
    ];
    for (const [query, name, ar] of cases) {
        const api = fixture(path => path.includes('cloudsearch')
            ? { result: { songs: [{ id: 5, name, ar }] } }
            : { lrc: { lyric: '[00:00]fixture' } });
        assert.equal((await api.batchFetchFirstSong(query)).id, 5, query);
    }
});

test('只匹配合作者和翻唱版均留给手选，不自动取用', async () => {
    const api = fixture(path => {
        assert.ok(path.includes('cloudsearch'));
        return { result: { songs: [
            { id: 1, name: '测试', ar: ['丙', '乙'] },
            { id: 2, name: '测试 (feat. 乙) [Cover]', ar: ['甲', '乙'] }
        ] } };
    });
    await assert.rejects(api.batchFetchFirstSong('测试 - 甲 feat. 乙'), err =>
        Array.from(err.alternatives, song => song.id).join() === '1,2');
});

test('非 JSON 的 HTTP 405 也能重试，保留补查前的候选', async () => {
    const api = fixture(() => ({}));
    let n = 0;
    api.setTimeout = callback => callback();
    api.GM_xmlhttpRequest = req => req.onload(++n === 1
        ? { status: 200, responseText: JSON.stringify({ result: { songs: [{ id: 1, name: '测试', ar: ['丙'] }] } }) }
        : { status: 405, responseText: '<html>busy</html>' });
    await assert.rejects(api.batchFetchFirstSong('测试 - 甲'), err =>
        err.status === 405 && err.alternatives[0].id === 1);
    assert.equal(n, 4);
    assert.doesNotMatch(api.batchLogs.join('\n'), /<html>/);
});

test('复制等待管理器回调，超时不报成功，重复歌曲的压缩包文件名互不覆盖', async () => {
    const api = fixture(() => ({}));
    api.navigator = {};
    api.clearTimeout = () => {};
    let expire, confirm;
    api.setTimeout = fn => { expire = fn; };
    api.GM_setClipboard = (_, type, callback) => { confirm = callback; };
    const write = api.batchWriteClipboard('sample');
    expire();
    await assert.rejects(write, /超时/);
    const second = api.batchWriteClipboard('sample');
    confirm();
    assert.equal(await second, 'GM_setClipboard');
    const song = { name: '测试', artists: '甲', id: 123, ass: 'sample' };
    const files = api.batchAssFiles([song, song, song]);
    assert.equal(new Set(files.map(file => file.name)).size, 3);
});

test('Google 搜索带上指定歌手，保留符号，未填歌手时只带歌名和歌词', () => {
    const api = fixture();
    for (const [input, expected] of [
        ['じゃあね。 - KEISUKE', 'じゃあね。 KEISUKE'],
        ['Sea glass - 甘葛すもあ', 'Sea glass 甘葛すもあ'],
        ['Merry Christmas without You', 'Merry Christmas without You'],
        ['Snow halation', 'Snow halation'],
        ["Burnin' X'mas - T.M.Revolution", "Burnin' X'mas T.M.Revolution"],
        ['Snow fairy - FUNKIST', 'Snow fairy FUNKIST'],
        ['Snow fairy\tFUNKIST', 'Snow fairy FUNKIST'],
        ['A+B & C# / 100% - 甲 feat. 乙', 'A+B & C# / 100% 甲 feat. 乙'],
        ['曲名 - A & B #1', '曲名 A & B #1'],
        ['生日快乐', '生日快乐']
    ]) {
        const url = new URL(api.batchGoogleLyricsUrl(input));
        assert.equal(url.origin + url.pathname, 'https://www.google.com/search');
        assert.deepEqual([...url.searchParams], [['q', expected + ' 歌词']]);
        assert.equal(url.hash, '');
    }
});

test('含空格的歌名整行搜索，优先完整匹配，未命中也不按首个空格拆分', async () => {
    for (const title of ['Merry Christmas without You', 'Snow halation', '東京 Love Story']) {
        const searches = [];
        const api = fixture((path, params) => {
            if (path.includes('cloudsearch')) {
                searches.push(params.s);
                return { result: { songs: [
                    { id: 1, name: title.split(' ')[0], ar: [title.slice(title.indexOf(' ') + 1)] },
                    { id: 2, name: title, ar: ['Artist'] }
                ] } };
            }
            assert.equal(params.id, '2');
            return { lrc: { lyric: '[00:01]fixture' } };
        });
        assert.equal((await api.batchFetchFirstSong(title)).name, title);
        assert.deepEqual(searches, [title]);
        const empty = fixture(() => ({ result: { songs: [] } }));
        await assert.rejects(empty.batchFetchFirstSong(title), err =>
            err.searchTitle === title && !err.message.includes('歌手未匹配'));
    }
});

test('空格分隔的歌名和歌手经候选核对后，Google 保留歌手一次，重试仍用原词', async () => {
    for (const [title, artist] of [['メリクリ', 'BoA'], ['Snow fairy', 'FUNKIST'],
        ['シュガーソングとビターステップ', 'UNISON SQUARE GARDEN']]) {
        const query = title + ' ' + artist;
        const api = fixture((path, params) => {
            if (path.includes('cloudsearch')) return { result: { songs: [
                { id: 1, name: title, ar: ['Other'] }, { id: 2, name: title, ar: [artist] }
            ] } };
            assert.equal(params.id, '2');
            return { uncollected: true };
        });
        await assert.rejects(api.batchFetchFirstSong(query), err => {
            assert.match(err.message, /未收录/);
            const url = new URL(api.batchGoogleLyricsUrl(query));
            assert.equal(url.searchParams.get('q'), query + ' 歌词');
            assert.equal(api.batchFormatRetryQueries([{ query, error: err.message }]), query);
            return true;
        });
    }
});

test('团名前的符号不能被清洗成其他歌手', async () => {
    for (const name of ['=LOVE', '≠ME']) {
        const api = fixture(path => path.includes('cloudsearch') ? { result: { songs: [
            { id: 1, name: '曲名', ar: [name.slice(1)] }, { id: 2, name: '曲名', ar: [name] }
        ] } } : { lrc: { lyric: 'fixture' } });
        assert.equal((await api.batchFetchFirstSong('曲名 - ' + name)).id, 2);
    }
});

test('整行搜索只命中其他作品时，按识别出的歌名补搜，仍核对歌手和版本', async () => {
    const terms = [];
    const api = fixture((path, params) => {
        if (!path.includes('cloudsearch')) return { lrc: { lyric: '[00:00]fixture' } };
        terms.push(params.s);
        const songs = params.s === 'メリクリ BoA' ? [
            { id: 1, name: 'メリクリ (BoA)', ar: ['コロムビアオルゴール'] },
            { id: 2, name: 'Other', ar: ['BoA'] }
        ] : [
            { id: 3, name: 'メリクリ (Radio Edit)', ar: ['BoA'] },
            { id: 4, name: 'メリクリ (Anime ver.)', ar: ['BoA'] },
            { id: 5, name: 'メリクリ', ar: ['BoA'] }
        ];
        return { result: { songs } };
    });
    assert.equal((await api.batchFetchFirstSong('メリクリ BoA')).id, 5);
    assert.deepEqual(terms, ['メリクリ BoA', 'メリクリ']);
});

test('同制作人不同演唱者、独立副标题、重复 ID 和只有署名的响应都不能提前结束搜索', async () => {
    const ids = [];
    const song = (id, name, ...ar) => ({ id, name, ar });
    const api = fixture((path, params) => {
        if (path.includes('cloudsearch')) return { result: { songs: [
            song(1, '测试', '甲', '丙'), song(2, '测试 -love story-', '甲', '乙'),
            song(3, '测试～第二章', '甲', '乙'), song(4, '测试', '甲', '乙'),
            song(4, '测试', '甲', '乙'), song(5, '测试', '甲', '乙')
        ] } };
        ids.push(params.id);
        if (params.id === '4') return { lrc: { lyric: '[00:01]作词：甲' } };
        return { klyric: { lyric: '[1120,900](0,400,0)A(400,500,0)B' } };
    });
    const result = await api.batchFetchFirstSong('测试 - 甲 feat. 乙');
    assert.deepEqual(ids, ['4', '5']);
    assert.match(result.ass, /0:00:01\.12,0:00:02\.02.*,,AB/);
    assert.doesNotMatch(api.batchLogs.join('\n'), /作词：甲|,,AB/);
});

test('仅在常规搜索未命中时补查歌手，批内复用且再次核对标题', async () => {
    let lookups = 0;
    const api = fixture((path, params) => {
        if (params.type === '1') return { result: { songs: [] } };
        if (params.type === '100') return { result: { artists: [{ id: 7, name: '甲' }] } };
        if (path === '/api/v1/artist/7') {
            lookups++;
            return { hotSongs: [{ id: 9, name: '曲名', ar: ['甲'] }] };
        }
        return { lrc: { lyric: 'plain fixture' } };
    });
    const cache = new Map();
    await assert.rejects(api.batchFetchFirstSong('其他曲 - 甲', cache), /未找到匹配歌名/);
    const result = await api.batchFetchFirstSong('曲名 - 甲', cache);
    assert.equal(result.id, 9);
    assert.equal(result.hasTimestamps, false);
    assert.equal(lookups, 1);
});

test('指定团体成员时核对声优，不能仅凭团名选中短版', async () => {
    const query = 'ハッピー☆マテリアル - 麻帆良学園中等部2-A(相坂さよ、明石裕奈、朝倉和美、綾瀬夕映、和泉亜子、大河内アキラ)';
    const name = 'ハッピー☆マテリアル';
    const songs = [
        { id: 1, name, dt: 96293, ar: ['麻帆良学園中等部2-A'] },
        { id: 2, name, dt: 226626, ar: ['白鳥由里', '木村まどか', '笹川亜矢奈', '桑谷夏子', '山川琴美', '浅倉杏美'] }
    ];
    const api = fixture(path => path.includes('cloudsearch') ? { result: { songs } } : { lrc: { lyric: 'fixture' } });
    assert.equal((await api.batchFetchFirstSong(query)).id, 2);
    assert.match(api.batchLogs.join('\n'), /ID 2，3:47.*6\/6/);
    songs.pop();
    await assert.rejects(api.batchFetchFirstSong(query), err =>
        err.alternatives?.[0]?.id === 1 && err.message.includes('指定成员'));
});

test('缺失原因分开记录，重试词只含原始输入', () => {
    const api = fixture();
    const reason = data => api.batchReadLyricResponse(data, {}).reason;
    assert.match(reason({ nolyric: true }), /纯音乐/);
    assert.match(reason({ uncollected: true }), /未收录/);
    assert.match(reason({}), /未返回歌词正文/);
    assert.match(reason({ lrc: { lyric: '作詞：甲\n作曲：乙\n編曲：丙' } }), /署名/);
    assert.equal(api.batchFormatRetryQueries([
        { query: 'A - B', error: '无正文' }, { query: 'C', ass: 'done' }, { query: 'D', error: '405' }
    ]), 'A - B\nD');
});
