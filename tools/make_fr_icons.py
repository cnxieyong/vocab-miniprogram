# 生成跟读版用的 SVG 图标（路径照搬 index.html），每个图标按需要的颜色各出一份。
# 用法：python tools/make_fr_icons.py
import os

OUT = os.path.join(os.path.dirname(__file__), '..', 'assets', 'fr')
C = {'mute': '#6c6e74', 'acc': '#e8452c', 'white': '#ffffff', 'ink': '#17181b'}

ICONS = {
    # 底部标签
    'home': '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    'feat': '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
    'lib': '<path d="M3 6a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/>',
    'me': '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    # 播放控制
    'play': '<path d="M8 5v14l11-7z" fill="C"/>',
    'pause': '<path d="M7 5h3v14H7zM14 5h3v14h-3z" fill="C"/>',
    'prev': '<path d="M7 5v14M18 5l-8 7 8 7z" fill="C"/>',
    'next': '<path d="M17 5v14M6 5l8 7-8 7z" fill="C"/>',
    'rep': '<path d="M20 12a8 8 0 1 1-3-6.2M20 4v4h-4"/><path d="M11 10l2-1v6"/>',
    'list': '<path d="M4 6h16M4 12h10M4 18h10M17 15l3 3-3 3"/>',
    'back': '<path d="M15 5l-7 7 7 7"/>',
    'set': '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
    # 工具栏
    'follow': '<path d="M4 6h9M4 11h9M4 16h6M18 20V6M15 9l3-3 3 3"/>',
    'ab': '<path d="M4 9a8 8 0 0 1 14-3l2 2M20 15a8 8 0 0 1-14 3l-2-2M17 8h3V5M7 16H4v3"/><path d="M9 14.5l1.5-4 1.5 4M9.6 13h1.8M13 10.5v4h1.4a1 1 0 0 0 0-2H13h1.2a1 1 0 0 0 0-2z" stroke-width="1.2"/>',
    'mask': '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 14h18M7 16.5h2M11 16.5h2M15 16.5h2"/>',
    'delay': '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    'skip': '<path d="M4 9v6M7 7v10M10 9v6M14 12h7M18 9l3 3-3 3"/>',
    'edit': '<path d="M4 4h10M4 9h6M4 14h5M4 19h16M14 15l6-6-3-3-6 6v3z"/>',
    'vocab': '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
    'disp': '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 12h4M13 12h4M7 15h10"/>',
    # 底部模式
    'blind': '<path d="M6 9a6 6 0 1 1 9 5c-1.5 1-2 2-2 3.5A2.5 2.5 0 0 1 8 18"/><path d="M9.5 9a2.5 2.5 0 0 1 5 0"/>',
    'eye': '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    'mic': '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
    'exp': '<path d="M12 3l2 5 5 2-5 2-2 5-2-5-5-2 5-2zM19 15l1 2 2 1-2 1-1 2-1-2-2-1 2-1z"/>',
    'note': '<path d="M6 3h9l4 4v14H6zM9 12h7M9 16h7M14 3v5h5"/>',
    'dict': '<path d="M4 20l4-1 11-11-3-3L5 16z"/>',
    'ear': '<path d="M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v6H4zM17 14h3v6h-3z"/>',
}

# 每个图标要哪些颜色
NEED = {
    'home feat lib me': ['mute', 'acc'],
    'play pause': ['white', 'acc'],
    'prev next': ['acc', 'ink'],
    'rep list set back': ['ink', 'acc', 'white'],
    'follow ab mask delay skip edit vocab disp': ['ink', 'acc'],
    'blind eye mic exp note dict ear': ['ink', 'acc', 'white'],
}

os.makedirs(OUT, exist_ok=True)
n = 0
for names, colors in NEED.items():
    for name in names.split():
        for c in colors:
            body = ICONS[name].replace('fill="C"', 'fill="%s"' % C[c])
            svg = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="%s" '
                   'stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">%s</svg>') % (C[c], body)
            with open(os.path.join(OUT, '%s-%s.svg' % (name, c)), 'w', encoding='utf8') as f:
                f.write(svg)
            n += 1

# 导入材料的缩略图：深色底 + 朱红三角
with open(os.path.join(OUT, 'thumb.svg'), 'w', encoding='utf8') as f:
    f.write('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 90" preserveAspectRatio="xMidYMid slice">'
            '<rect width="160" height="90" fill="#2a2b30"/><path d="M70 30v30l26-15z" fill="#e8452c"/></svg>')
print('wrote', n + 1, 'icons to', os.path.abspath(OUT))
