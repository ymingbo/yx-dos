"""Regenerate offline using pypinyin 0.56.0 and jieba 0.42.1 data."""
import collections, json, re, unicodedata
from pathlib import Path


def plain(s):
    return ''.join(c for c in unicodedata.normalize('NFD', s.lower()).replace('u\u0308','v') if not unicodedata.combining(c))


def ranked(base, sing, phr, freq):
    old = {k:bytes.fromhex(''.join(v)).decode('gb2312') for k,v in base.items()}
    chars = set(''.join(old.values()))
    primary = {c:plain(sing.get(str(ord(c)), ',').split(',')[0]) for c in chars}
    counts = collections.Counter()
    support = collections.Counter()
    for word, readings in phr.items():
        if len(word)!=len(readings): continue
        for c, tones in zip(word,readings):
            if c not in chars or not tones: continue
            key = plain(tones[0])
            support[key,c] += 1
            counts[key,c] += freq.get(word,0)
    groups = collections.defaultdict(set)
    for k,cs in old.items(): groups[k].update(cs)
    for c in chars:
        k = primary[c]
        if re.fullmatch('[a-z]{1,6}',k) and (k in old or k in ('nv','lv','lve','nve','fo','dei')): groups[k].add(c)
    for (k,c),n in support.items():
        if (k in groups or k in ('dei','shei','zhei','fo')) and (n>=2 or counts[k,c]>=5):
            groups[k].add(c)
    # Common single-character input, including alternate readings with few phrases.
    preferred = dict(
        ben='本奔笨苯',a='啊阿',lu='路陆录露',nu='努怒奴',duo='多朵夺',zhong='中种重众',
        chong='重冲虫充',
        shi='是时事十使',
        ni='你尼泥拟',
        hao='好号浩',
        wo='我握',
        ta='他她它',
        de='的得地',
        di='地第低底',
        dei='得',
        le='了乐',
        yue='月越约乐',
        xing='行性形星',
        hang='行航杭',
        chang='长常场厂',
        zhang='张长章掌',
        huan='还换环欢',
        hai='还海孩',
        wei='为位未',
        da='大打',
        zhe='这着者',
        zhao='找照着招',
        zhuo='着桌卓',
        liao='了料聊',
        he='和合河何',
        huo='或活火和',
        kan='看',
        ge='个各歌',
        shu='书数树',
        shang='上商',
        shan='山善闪单',
        zhuang='装状庄',
        qing='请清情轻',
        nv='女',
        lv='绿旅率律',
        lve='略掠',
        nve='虐疟',
        bu='不部步',
        ren='人认任',
        yin='因音引银',
        pin='品拼',
        guo='国过果',
        yi='一以已意',
        ji='机几及级计',
        you='有又由友',
        zai='在再',
        ai='爱哎',
        ma='吗马妈',
        men='们门',
        shui='水谁',
        shei='谁',
        fo='佛',
        fu='服复福付佛',
        shuai='率帅摔',
        dan='但单蛋',
        chan='产缠',
        chuan='传船穿',
        zhuan='转专传',
        du='度读都',
        dou='都斗豆',
        zeng='增曾',
        ceng='曾层',
        bian='变边便',
        pian='片偏便',
        jiao='教叫交角',
        jue='觉决绝角',
        gu='古故股谷',
        zhi='之只知直指',
        dao='到道导',
        neng='能',
        ke='可科克',
        yao='要药摇',
        hui='会回汇',
        shuo='说',
        na='那拿哪',
        ne='呢',
        mei='没每美',
        mo='莫模没末',
        dui='对队',
        ba='把吧八',
        jian='见间建件',
        jia='家加价',
        cheng='成城程',
        gong='工公共功',
        ming='名明命',
        wen='文问闻',
        tian='天田',
        lai='来',
        qu='去区取')
    for k,cs in preferred.items(): groups[k].update(cs)
    result = {}
    for k,cs in sorted(groups.items()):
        if not cs: continue
        def order(c):
            common = preferred.get(k,'')
            score = counts[k,c] + (freq.get(c,0) if primary[c]==k else 0)
            return (common.index(c) if c in common else 99,-score,c.encode('gb2312'))
        result[k]=[c.encode('gb2312').hex() for c in sorted(cs,key=order)]
    return result


if __name__ == '__main__':
    import jieba, pypinyin
    root = Path(__file__).resolve().parent
    py = Path(pypinyin.__file__).parent
    words = Path(jieba.__file__).parent / 'dict.txt'
    freq = {w:int(n) for w,n,*_ in (row.split() for row in words.read_text(encoding='utf8').splitlines()) if n.isdigit()}
    load = lambda f: json.loads(f.read_text(encoding='utf8'))
    table = ranked(load(root/'pinyin-map.json'),load(py/'pinyin_dict.json'),load(py/'phrases_dict.json'),freq)
    (root/'pinyin-ranked.json').write_text(json.dumps(table,indent=1)+'\n', encoding='utf8')
