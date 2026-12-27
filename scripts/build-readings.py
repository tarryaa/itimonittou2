"""Build offline ruby spans from the Sudachi draft and reviewed history readings."""
import argparse
import csv
import json
import re
from pathlib import Path
from sudachipy import dictionary, tokenizer

ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--review-dir', type=Path, help='Optional output directory for reading review files')
REVIEW = parser.parse_args().review_dir
if REVIEW:
    REVIEW.mkdir(parents=True, exist_ok=True)
source = json.loads((ROOT / 'public/data/original.json').read_text())
corrections = json.loads((ROOT / 'src/material-corrections.json').read_text())
if corrections['dataset_id'] != source['dataset_id']:
    raise ValueError('Material corrections must target the shipped dataset')
for collection, replacements in corrections['changes'].items():
    by_id = {row['id']: row for row in source[collection]}
    for change in replacements:
        after = change['after']
        row_id = (after or change['before'])['id']
        if by_id.get(row_id) != change['before']:
            raise ValueError(f"Material correction does not match its source: {row_id}")
        if after is None:
            del by_id[row_id]
        else:
            by_id[row_id] = after
    source[collection] = list(by_id.values())
analyzer = dictionary.Dictionary().tokenizer()

def kanji(char):
    return char in '々〆〇' or '\u3400' <= char <= '\u9fff' or '\uf900' <= char <= '\ufaff' or '\U00020000' <= char <= '\U0002ffff'

def hira(text):
    return ''.join(chr(ord(c) - 0x60) if '\u30a1' <= c <= '\u30f6' else c for c in text)

def length16(text):
    return len(text.encode('utf-16-le')) // 2

def split_reading(surface, reading):
    """Align literal kana against the reading, keeping okurigana on the baseline."""
    pieces = []
    for c in surface:
        k = kanji(c)
        if pieces and pieces[-1][0] == k:
            pieces[-1] = (k, pieces[-1][1] + c)
        else:
            pieces.append((k, c))
    cursor = 0
    offset = 0
    spans = []
    for i, (has_kanji, piece) in enumerate(pieces):
        if not has_kanji:
            literal = hira(piece).replace('ヶ', 'が').replace('ヵ', 'か')
            if not reading.startswith(literal, cursor):
                return []
            cursor += len(literal)
        else:
            suffix = hira(pieces[i + 1][1]).replace('ヶ', 'が').replace('ヵ', 'か') if i + 1 < len(pieces) else ''
            end = reading.find(suffix, cursor + 1) if suffix else len(reading)
            if end < 0 or end == cursor:
                return []
            spans.append((offset, offset + len(piece), reading[cursor:end]))
            cursor = end
        offset += len(piece)
    return spans if cursor == len(reading) else []

def draft(text):
    spans = []
    for token in analyzer.tokenize(text, tokenizer.Tokenizer.SplitMode.C):
        surface = token.surface()
        if not any(map(kanji, surface)):
            continue
        reading = hira(token.reading_form())
        if any(map(kanji, reading)):
            continue
        for start, end, value in split_reading(surface, reading):
            if not re.fullmatch('[ぁ-ゖー]+', value):
                continue
            spans.append((token.begin() + start, token.begin() + end, value))
    cursor = 0
    markup = ''
    for start, end, reading in spans:
        markup += text[cursor:start] + '{' + text[start:end] + '|' + reading + '}'
        cursor = end
    return markup + text[cursor:]

entries = {}
answers = {a['id']: a for a in source['answers']}
pages = {p['id']: p['page_number'] for p in source['pages']}

def segment_text(seg):
    if seg['type'] == 'blank':
        answer = answers.get(seg.get('answer_id'), {})
        return str(answer.get('fill_text') or answer.get('text', ''))
    return seg.get('text', '')

def add(key, text, page, context):
    if isinstance(text, (int, float)):
        text = str(text)
    if not isinstance(text, str) or not any(map(kanji, text)):
        return
    entries[key] = {'text': text, 'page': page, 'context': context}

for q in sorted(source['questions'], key=lambda q: int(q['page_id'].split('p')[-1]) if q['page_id'].split('p')[-1].isdigit() else 0):
    page = pages.get(q['page_id'], 0)
    passages = [q['segments']] + [note.get('segments', []) for note in q.get('notes', [])]
    for passage in passages:
        context = ''.join(map(segment_text, passage))
        for seg in passage:
            if seg['type'] in {'blank', 'red_text'} or seg.get('style', {}).get('color') == 'red':
                add(seg['id'], segment_text(seg), page, context)
for extra in source.get('page_extras', []):
    for seg in extra.get('segments', []):
        if seg['type'] == 'red_text' or seg.get('style', {}).get('color') == 'red':
            add(seg['id'], seg.get('text', ''), 0, extra.get('heading', '補足'))
# Match TableContent's derived segment IDs for masked textual cells.
metadata = {'id','page_id','related_question_id','heading','title','status','type','source_image','page_side','source_area','blank_id','answer_id','figure_id','illustration','diagram','temple_plans','city_plan','column_groups','col_span','row_span'}
for table in source.get('tables', []):
    page = pages.get(table['page_id'], 0)
    def walk(value, path, mask=False):
        if isinstance(value, (str, int, float)):
            if mask: add(f"{table['id']}-{path}", value, page, table.get('heading', '図表'))
        elif isinstance(value, list):
            for i, item in enumerate(value): walk(item, f'{path}-{i}', mask)
        elif isinstance(value, dict):
            if 'parts' in value:
                for i, part in enumerate(value['parts']):
                    if part.get('red'):
                        add(f"{table['id']}-{path}-part-{i}", part['text'], page, table.get('heading', '図表'))
                return
            linked = answers.get(value.get('answer_id'))
            if linked and linked['blank_id'] == value.get('blank_id'):
                add(linked['blank_id'], linked.get('fill_text') or linked['text'], page, table.get('heading', '図表'))
                if 'answer' in value and str(value['answer']) != linked['text']:
                    add(f"{table['id']}-{path}-source-answer", value['answer'], page, table.get('heading', '図表'))
            elif 'answer' in value:
                add(f"{table['id']}-{path}-answer", value['answer'], page, table.get('heading', '図表'))
            for key, item in value.items():
                if key not in metadata and key not in {'label','key','answer'}: walk(item, f'{path}-{key}', mask or key.isdigit())
    for i, col in enumerate(table.get('columns', [])): walk(col, f'column-{i}')
    for i, row in enumerate(table.get('rows', [])):
        for j, cell in enumerate(row): walk(cell, f'row-{i}-{j}')
    for i, panel in enumerate(table.get('diagram', {}).get('panels', [])):
        for j, cell in enumerate(panel['cells']):
            if 'parts' in cell:
                walk(cell, f'diagram-{i}-{j}')
            elif cell.get('red'):
                add(f"{table['id']}-diagram-{i}-{j}", cell['text'], page, table.get('heading', '図'))
    if tree := table.get('tree'):
        def walk_tree(node, path):
            if 'parts' in node: walk(node, path)
            for i, child in enumerate(node.get('children', [])):
                walk_tree(child, f'{path}-{i}')
        walk_tree(tree['root'], 'tree')
    for key, val in table.items():
        if key not in metadata and key not in {'columns','rows','tree'}: walk(val, key)

groups = {}
for key, item in entries.items():
    groups.setdefault(item['text'], []).append((key, item))
review = []
for number, (text, items) in enumerate(sorted(groups.items(), key=lambda pair: min(x[1]['page'] for x in pair[1]))):
    review.append({'id': f'r{number:04}', 'text': text, 'draft': draft(text), 'pages': sorted(set(i['page'] for _, i in items)), 'context': items[0][1]['context'], 'segments': [key for key, _ in items]})
# Corrections use exact spelling and optional segment-specific context.
overrides = json.loads((ROOT / 'scripts/readings-overrides.json').read_text())
overrides_by_id = {
    'jp-kana-001-p018-c03-q04-s02-n01-r02': '{土|ど}',  # 土器
    'jp-kana-001-p019-c03-q07-r01': '{稲|いな}',  # 稲作
    'jp-kana-001-p019-c03-q07-s01-r01': '{畑|はた}',  # 畑作
    'jp-kana-001-p023-c04-q13-n01-r01': '{明|めい}',  # 明帝
    'jp-kana-001-p025-c05-q09-n01-t02-photo-r02': '{七|しち}',  # 七国諸軍事
    'jp-kana-001-p028-c07-q03-s02-b02': '{秦|はた}',
    'jp-kana-001-p029-c07-q04-n01-r03': '{暦|れき}',  # 暦博士
    'jp-kana-001-p029-c07-q05-s02-n01-r01': '{壬申|みずのえさる}',  # 干支
    'jp-kana-001-p035-c09-q09-s01-t02-photo-r02': '{仁|じん}',  # 冠位十二階
    'jp-kana-001-p034-c09-q06-n02-r01': '{高麗|こま}',
    # These boxes contain only the part before the following kanji.
    'jp-kana-001-p046-c13-q06-b02': '{八|はっ}',  # 八省
    'jp-kana-001-p054-c16-q04-s01-b01': '{左|さ}',  # 左京
    'jp-kana-001-p054-c16-q04-s01-b02': '{右|う}',  # 右京
    'jp-kana-001-p055-c16-q04-s04-b02': '{外|げ}',  # 外京
    'jp-kana-001-p055-c16-q04-s04-b03': '{右|う}',  # 右京
    'jp-kana-001-p055-c16-q04-s04-b04': '{左|さ}',  # 左京
    'jp-kana-001-p056-c16-q14-s01-n01-r03': '{種子|たね}',  # 種子島
    'jp-kana-001-p058-c17-q05-s01-t03-photo-r02': '{北|ほっ}',  # 北家
    'jp-kana-001-p061-c18-q04-s02-r01': '{仁王|にんのう}',  # 仁王経
    'jp-kana-001-p067-c20-q04-s03-b02': '{右|う}',  # 右京
    'jp-kana-001-p067-c20-q04-s03-b03': '{左|さ}',  # 左京
    'jp-kana-001-p067-c20-q04-s03-b04': '{西|にしの}',  # 西市
    'jp-kana-001-p067-c20-q04-s03-b05': '{東|ひがしの}',  # 東市
    'jp-kana-001-p072-c21-q12-t01-photo-r02': '{東|とう}',  # 東寺
    'jp-kana-001-p069-c20-q19-b02': '{北|ほっ}',  # 北家
    'jp-kana-001-p074-c22-q01-t01-photo-r02': '{北|ほっ}',  # 北家
    'jp-kana-001-p074-c22-q01-photo-n01-photo-r02': '{北|ほっ}',  # 北家
    'jp-kana-001-p077-c23-q01-s01-t01-photo-r02': '{北|ほっ}',  # 北家
    'jp-kana-001-p078-c23-q12-n01-t01-photo-r12': '{清|しん}',  # 清朝
    'jp-kana-001-p077-c23-q02-b01': '{北|ほっ}',  # 北家
    'jp-kana-001-p126-c39-q03-s02-b02': '{北|ほく}',  # 北朝
    # The early service group, a prince's name, and the ministry.
    'jp-kana-001-p032-c08-q06-s01-n01-r01': '{長谷|はつせ}',  # 長谷部
    'jp-kana-001-p032-c08-q06-s01-n01-r02': '{春日|かすか}',  # 春日部
    'jp-kana-001-p032-c08-q06-s01-n01-r03': '{刑|おしさか}',  # 刑部
    'jp-kana-001-p032-c08-q06-s01-n01-r04': '{穴穂|あなほ}',  # 穴穂部
    'jp-kana-001-p032-c08-q07-s03-n01-r04': '{忌|いん}',  # 忌部
    'jp-kana-001-p046-c13-q03-b01': '{刑部|おさかべ}',
    'jp-kana-001-p047-c13-q09-s05-b01': '{刑部|ぎょうぶ}',
    # The court official in the 応天門の変 and the Buddhist monk.
    'jp-kana-001-p074-c22-q04-b02': '{源信|みなもとのまこと}',
    'jp-kana-001-p083-c25-q04-r02': '{源信|げんしん}',
    # The printed note masks only 太 or 大 in each compound.
    'jp-kana-001-p094-c29-q05-n01-photo-r02': '{太|だい}',  # 太政官
    'jp-kana-001-p094-c29-q05-n01-photo-r04': '{太|だい}',  # 太政大臣
    'jp-kana-001-p094-c29-q05-n01-photo-r06': '{太|だい}',  # 太上天皇
    'jp-kana-001-p094-c29-q05-n01-photo-r08': '{太|たい}',  # 皇太子
    'jp-kana-001-p094-c29-q05-n01-photo-r10': '{太|たい}',  # 皇太后
    'jp-kana-001-p094-c29-q05-n01-photo-r12': '{太|たい}',  # 太閤
    'jp-kana-001-p094-c29-q05-n01-photo-r14': '{太|たい}',  # 好太王碑
    'jp-kana-001-p094-c29-q05-n01-photo-r16': '{大|だ}',  # 大宰府
    'jp-kana-001-p094-c29-q05-n01-photo-r18': '{太|だ}',  # 太宰治
    'jp-kana-001-p094-c29-q05-n01-photo-r20': '{太|だ}',  # 太宰春台
    'jp-kana-001-p094-c29-q05-n01-photo-r22': '{太|おおの}',  # 太安万侶
    'jp-kana-001-p094-c29-q05-n01-photo-r24': '{大|おお}',  # 大田文
    'jp-kana-001-p094-c29-q05-n01-photo-r26': '{太|たい}',  # 太平記
    'jp-kana-001-p094-c29-q05-n01-photo-r28': '{太|たい}',  # 太平洋
    'jp-kana-001-p094-c29-q05-n01-photo-r30': '{大|たい}',  # 大西洋
    'jp-kana-001-p094-c29-q05-n01-photo-r32': '{大|おお}',  # 大伴氏
}
# Keep readings scoped to the printed occurrence. For example, 中山 is
# followed by 道 outside the answer box. Do not re-tokenize that box in isolation.
pending = []
no_ruby = set()
for start_page, end_page in [(160, 247), (250, 281), (282, 402)]:
    expected = {key for key, item in entries.items() if start_page <= item['page'] <= end_page}
    with (ROOT / f'scripts/readings-p{start_page}-p{end_page}.tsv').open(encoding='utf-8') as file:
        for row in csv.DictReader(file, delimiter='\t'):
            key = row['segment_id']
            if key not in expected or key in overrides_by_id:
                raise ValueError(f'Unexpected or duplicate reading: {key}')
            expected.remove(key)
            overrides_by_id[key] = row['markup']
            if row['check'] == 'no-ruby':
                if row['markup'] != entries[key]['text']:
                    raise ValueError(f'Expected plain text for {key}')
                no_ruby.add(key)
            elif row['check'] != '-':
                pending.append((key, row['check']))
    if expected:
        raise ValueError(f'Missing reading decisions: {sorted(expected)}')

unknown_terms = overrides.keys() - groups.keys()
unknown_ids = overrides_by_id.keys() - entries.keys()
if unknown_terms or unknown_ids:
    raise ValueError(f'Unknown reading overrides: {sorted(unknown_terms)} / {sorted(unknown_ids)}')
pattern = re.compile(r'\{([^{}|]+)\|([^{}|]+)\}')
result = {}
missing = []
for item in review:
    for key in item['segments']:
        base = item['text']
        markup = overrides_by_id.get(key, overrides.get(base, item['draft']))
        if REVIEW:
            entries[key]['reading_markup'] = markup
        if pattern.sub(r'\1', markup) != base:
            raise ValueError(f'Base text changed for {key}: {markup}')
        if key in no_ruby:
            result[key] = {'text': base, 'ruby': []}
            continue
        ruby = []
        end = 0
        offset = 0
        covered = set()
        for match in pattern.finditer(markup):
            spelling, reading = match.groups()
            if not all(map(kanji, spelling)) or not re.fullmatch('[ぁ-ゖァ-ヺー]+', reading):
                raise ValueError(f'Invalid ruby for {key}: {match.group()}')
            offset += len(markup[end:match.start()])
            covered.update(range(offset, offset + len(spelling)))
            ruby.append({'start': length16(base[:offset]), 'end': length16(base[:offset + len(spelling)]), 'reading': reading})
            offset += len(spelling)
            end = match.end()
        if ruby:
            result[key] = {'text': base, 'ruby': ruby}
        if any(kanji(char) and index not in covered for index, char in enumerate(base)):
            missing.append((key, base, markup))
if any(key in overrides_by_id and entries[key]['page'] >= 160 for key, _, _ in missing):
    raise ValueError(f'Incomplete reviewed readings: {missing}')

# Use the same decisions for the in-app review list and the learning cards.
checks = []
for key, note in pending:
    entry = entries[key]
    question = re.search(r'-q(\d+)(?:-s(\d+))?', key)
    label = f"p.{entry['page']} 問{int(question[1])}"
    if question[2]:
        label += chr(0x2460 + int(question[2]) - 1)
    if '-n' in key:
        label += ' 補足'
    reading = pattern.sub(r'\2', overrides_by_id[key])
    checks.append({'id': key, 'label': label, 'term': entry['text'], 'reading': reading, 'note': note})
(ROOT / 'src/reading-checks.generated.json').write_text(json.dumps(checks, ensure_ascii=False, indent=2) + '\n')
(ROOT / 'src/readings.generated.json').write_text(json.dumps(result, ensure_ascii=False, separators=(',', ':')) + '\n')
if REVIEW:
    (REVIEW/'all.json').write_text(json.dumps(review, ensure_ascii=False, indent=2))
    (REVIEW/'entries.json').write_text(json.dumps(entries, ensure_ascii=False, indent=2))
    (REVIEW / 'unresolved.json').write_text(json.dumps(missing, ensure_ascii=False, indent=2))
print(f'{len(result) - len(no_ruby)} annotated, {len(no_ruby)} intentionally plain, {len(missing)} unresolved out of {len(entries)}')
