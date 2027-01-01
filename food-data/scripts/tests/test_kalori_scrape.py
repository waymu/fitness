"""kalori_scrape.py: the parsers on trimmed real pages (fixtures/kalori/), wanted, compact, diff, coverage, the exit
codes, and a fake kalori.jp (a local http.server serving fixture-derived pages) crawled, re-crawled, changed and
drifted. No network. Run (from the repo root): python3 -I -m unittest discover -s food-data/scripts/tests

Fixtures (kalori.jp, 2026-11-14), scripts, styles, classes and most of the page around the parts read cut away:
shops_index (3 category sections), listing_p1 / listing_last / listing_404 (名代富士そば, 25 products on 2 pages),
product_normal (推定 badges), product_drink (スターバックス, no badges), product_ended (販売終了かも？),
product_zero (a 0 kcal tea: no table, values in the JSON-LD and meta); product_nonut is derived, a real tea page with
its values taken out: none of the 9 old no-nutrition pages checked shows nothing at all. The layout since ~12-20
(2026-12-25, trimmed alike; its JSON-LD at the body's end): product_allest (資さんうどん: an all-estimated table, one
header badge and none a row; 糖質, 食物繊維 「—」), product_mixed (夢庵: an official kcal and salt, the rest 推定).
"""
import contextlib, gzip, io, json, os, re, shutil, signal, sys, tempfile, threading, unittest, urllib.error
import urllib.parse
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import kalori_scrape as K  # noqa: E402

FIX = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fixtures', 'kalori')


def fixture(name):
    with open(os.path.join(FIX, name), encoding='utf-8') as fh:
        return fh.read()


def without_table(html):
    """The nutrient rows gone (a layout drift)."""
    return re.sub(r'<div> <div> <span> カロリー.*?塩分.*?</div> </div>', '', html, count=1, flags=re.S)


class Parsers(unittest.TestCase):
    def test_shops_index(self):
        h = fixture('shops_index.html')
        self.assertEqual(len(K.parse_shops_index(h)), 12)
        cats = K.parse_shop_categories(h)
        self.assertEqual(cats['seven-eleven'], 'convenience')
        self.assertEqual(cats['kaldi'], 'supermarket')
        self.assertEqual(cats['sukiya'], 'gyudon')

    def test_listings(self):
        exp, ids, pages = K.parse_listing(fixture('listing_p1.html'), 'fujisoba')
        self.assertEqual((exp, len(ids), pages), (25, 25, 2))
        exp, ids, _ = K.parse_listing(fixture('listing_last.html'), 'fujisoba')
        self.assertEqual((exp, ids), (25, {'2764924'}))
        self.assertEqual(K.parse_listing(fixture('listing_404.html'), 'fujisoba')[:2], (None, set()))
        self.assertEqual(K.parse_listing(fixture('listing_p1.html'), 'other')[1], set())

    def test_normal_with_badges(self):
        kind, f = K.classify(fixture('product_normal.html'))
        self.assertEqual(kind, 'record')
        self.assertEqual({k: n['v'] for k, n in f['nutrients'].items()},
                         {'kcal': 310.0, 'p': 11.5, 'f': 1.8, 'c': 62.0, 'sugar': 58.0, 'fiber': 4.0, 'salt': 4.5})
        self.assertTrue(all(n['est'] for n in f['nutrients'].values()))
        self.assertEqual((f['name'], f['shop_name'], f['genre'], f['image_id'], f['ended'], f['table']),
                         ('かけそば(うどん)', '名代富士そば', 'noodle', 29258, False, True))

    def test_shop_name_from_the_seller(self):
        # pages without menuAddOn name the shop as the offer's seller
        html = fixture('product_normal.html').replace(
            '"menuAddOn":"名代富士そば"', '"offers":{"@type":"Offer","price":480,"seller":{"@type":"Organization","name":"名代富士そば"}}')
        self.assertNotIn('menuAddOn', html)
        self.assertEqual(K.classify(html)[1]['shop_name'], '名代富士そば')
        self.assertEqual(K.shop_name_of({'offers': [{'seller': {'name': ' すき家 '}}]}), 'すき家')
        self.assertIsNone(K.shop_name_of({'offers': {'price': 1}}))
        # neither (a page with no price): the breadcrumb's shop, the crumb linking its listing
        crumbs = ('<script type="application/ld+json">{"@type":"BreadcrumbList","itemListElement":['
                  '{"position":2,"name":"ショップ一覧","item":"https://kalori.jp/ja/shops/"},'
                  '{"position":3,"name":"スターバックス","item":"https://kalori.jp/ja/shops/starbucks/products/"},'
                  '{"position":4,"name":"ラテ","item":"https://kalori.jp/ja/shops/starbucks/products/3106035/"}]}</script>')
        bare = nameless(fixture('product_drink.html'))
        self.assertIsNone(K.classify(bare)[1]['shop_name'])
        self.assertEqual(K.classify(bare.replace('</head>', crumbs + '</head>', 1))[1]['shop_name'], 'スターバックス')

    def test_drink(self):
        kind, f = K.classify(fixture('product_drink.html'))
        self.assertEqual(kind, 'record')
        self.assertFalse(any(n['est'] for n in f['nutrients'].values()))
        self.assertEqual(f['nutrients']['kcal']['v'], 368.0)
        self.assertEqual(f['nutrients']['salt']['v'], 0.7)   # 275 mg sodium / 393.4
        self.assertEqual(f['genre'], 'coffee')

    def test_all_estimated_header(self):
        """Since ~12-20 an all-estimated table carries one header badge, no row its own (the canary's exit 4 from
        12-22: every value read as official)."""
        kind, f = K.classify(fixture('product_allest.html'))
        self.assertEqual(kind, 'record')
        self.assertEqual(f['nutrients'], {k: {'v': v, 'est': True} for k, v in
                                          (('kcal', 280.0), ('p', 8.0), ('f', 1.0), ('c', 60.0), ('salt', 4.5))})
        self.assertEqual((f['name'], f['shop_name'], f['genre'], f['image_id'], f['ended'], f['table']),
                         ('かけうどん', '資さんうどん', 'noodle', 45654, False, True))
        header = re.compile(r'<div data-testid="nutrition-all-estimated">.*?</div>', re.S)
        bare = header.sub('', fixture('product_allest.html'))   # what 3 saw
        self.assertFalse(any(n['est'] for n in K.classify(bare)[1]['nutrients'].values()))
        # its sentence alone says it too; after the table (a card, a note) it says nothing of this one
        self.assertTrue(K.classify(header.sub('<p>この表の値はすべて AI の推定です</p>', fixture('product_allest.html')))
                        [1]['nutrients']['kcal']['est'])
        late = fixture('product_mixed.html').replace('</main>', '<p>この表の値はすべて AI の推定です</p></main>')
        self.assertFalse(K.classify(late)[1]['nutrients']['kcal']['est'])

    def test_dash_cells(self):
        """A 「—」 cell (since ~12-20 drawn for a row left out) is no row, never the next cell's value."""
        h = fixture('product_allest.html')
        self.assertEqual(sorted(K.parse_nutrient_table(h)), ['c', 'f', 'kcal', 'p', 'salt'])   # 糖質, 食物繊維 「—」
        sugar = h.replace('<span> 糖質 </span> <span> — </span>', '<span> 糖質 </span> <span> 3.0g </span>')
        self.assertEqual({k: v for k, (v, _) in K.parse_nutrient_table(sugar).items() if k in ('sugar', 'fiber', 'salt')},
                         {'sugar': 3.0, 'salt': 4.5})
        # the last cell 「—」 too: nothing from past the table (a similar product's card)
        last = h.replace('<span> 4.5g </span>', '<span> — </span>').replace(
            '</main>', '<div><span>630<!-- -->kcal</span></div></main>')
        self.assertEqual(sorted(K.parse_nutrient_table(last)), ['c', 'f', 'kcal', 'p'])

    def test_new_layout_mixed(self):
        kind, f = K.classify(fixture('product_mixed.html'))
        self.assertEqual(kind, 'record')
        self.assertEqual({k: (n['v'], n['est']) for k, n in f['nutrients'].items()},
                         {'kcal': (765.0, False), 'p': (28.0, True), 'f': (29.0, True), 'c': (97.0, True),
                          'sugar': (92.0, True), 'fiber': (5.0, True), 'salt': (5.5, False)})
        self.assertEqual((f['shop_name'], f['genre'], f['image_id']), ('夢庵', 'set-meal', 139403))

    def test_shapes_faq_and_json_ld(self):
        for name, shape, faq in (('product_allest.html', 'est', 'est'), ('product_mixed.html', 'mixed', 'mixed'),
                                 ('product_normal.html', 'est', None), ('product_drink.html', 'official', None),
                                 ('product_zero.html', None, None)):
            h = fixture(name)
            self.assertEqual((K.table_shape(K.classify(h)[1]), K.faq_shape(h), K.ld_disagrees(h)), (shape, faq, []),
                             name)
        official = fixture('product_mixed.html').replace(
            '一部の項目は夢庵の公式の値、「推定」と表示した項目は AI による推定値です。', '夢庵が公式に公開している栄養成分の値です。')
        self.assertEqual(K.faq_shape(official), 'official')
        # the pattern before (a label's value searched past its cell): 糖質 took 塩分's 4.5, 塩分 lost
        before = re.compile(r'>\s*(カロリー|タンパク質|脂質|炭水化物|糖質|食物繊維|塩分)\s*<(.*?)(?:kcal|g)\s*<', re.S)
        with mock.patch.object(K, 'ROW', before):
            self.assertEqual(K.parse_nutrient_table(fixture('product_allest.html'))['sugar'][0], 4.5)
            self.assertEqual(K.ld_disagrees(fixture('product_allest.html')), ['salt not shown, its JSON-LD 4.5'])

    def test_ended(self):
        kind, f = K.classify(fixture('product_ended.html'))
        self.assertEqual(kind, 'record')
        self.assertTrue(f['ended'])
        self.assertEqual(f['nutrients']['kcal']['v'], 486.0)

    def test_zero_kcal_without_table(self):
        kind, f = K.classify(fixture('product_zero.html'))
        self.assertEqual(kind, 'record')
        self.assertFalse(f['table'])
        self.assertEqual(f['nutrients'], {k: {'v': 0.0, 'est': True} for k in ('kcal', 'p', 'f', 'c')})
        # no JSON-LD nutrition: its description, then the meta description (not the similar product's values)
        h = re.sub(r',"nutrition":\{[^{}]*\}', '', fixture('product_zero.html'))
        self.assertEqual(K.classify(h)[1]['nutrients']['kcal'], {'v': 0.0, 'est': True})
        h = h.replace('。カロリー0kcal、タンパク質0g、脂質0g、炭水化物0g。', '。')
        self.assertEqual(K.classify(h)[0], 'record')
        h = h.replace('の栄養成分情報。0.0kcal、P0.0g、F0.0g、C0.0g。', 'の栄養成分情報。')
        self.assertEqual(K.classify(h)[0], 'no_nutrition')

    def test_tableless_value_missing(self):
        h = fixture('product_zero.html').replace('"proteinContent":"0 g",', '')
        self.assertEqual(sorted(K.classify(h)[1]['nutrients']), ['c', 'f', 'kcal'])   # no {'v': None}

    def test_true_no_nutrition(self):
        kind, title = K.classify(fixture('product_nonut.html'))
        self.assertEqual(kind, 'no_nutrition')
        self.assertIn('ウーロン茶', title)

    def test_drift(self):
        h = without_table(fixture('product_normal.html'))
        self.assertEqual(K.parse_nutrient_table(h), {})
        self.assertEqual(K.classify(h)[0], 'drift')   # kcal in the title, no table
        self.assertEqual(K.classify(re.sub(r'<script type="application/ld\+json">.*?</script>', '',
                                           fixture('product_normal.html'), flags=re.S))[0], 'drift')
        self.assertEqual(K.classify('<html><title>x</title></html>')[0], 'failed')

    def test_sitemap(self):
        kids, urls = K.parse_sitemap(b'<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><sitemap>'
                                     b'<loc>https://kalori.jp/s-1.xml</loc></sitemap></sitemapindex>')
        self.assertEqual((kids, urls), (['https://kalori.jp/s-1.xml'], {}))
        _, urls = K.parse_sitemap(
            b'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://kalori.jp/ja/shops/a/'
            b'products/1/</loc><lastmod>2026-01-01</lastmod></url><url><loc>https://kalori.jp/en/shops/a/products/1/'
            b'</loc></url><url><loc>https://kalori.jp/ja/shops/a/products/</loc></url></urlset>')
        self.assertEqual(urls, {('a', '1'): '2026-01-01'})


def nameless(html):
    """A product page that names no shop: no menuAddOn, no breadcrumb."""
    html = re.sub(r'"menuAddOn":"[^"]*",?', '', html)
    return re.sub(r'<script type="application/ld\+json">\{"@context":"https://schema.org","@type":"BreadcrumbList".*?</script>',
                  '', html, flags=re.S)


def rec(shop, pid, at='2026-11-01T00:00:00+00:00', lastmod='L1', kcal=100.0, **kw):
    r = {'shop': shop, 'id': str(pid), 'url': 'u', 'lastmod': lastmod, 'fetched_at': at, 'parser': K.PARSER_VERSION,
         'listed': True, 'name': 'n%s' % pid, 'shop_name': 's', 'shop_category': None, 'genre': None, 'ended': False,
         'image_id': None, 'table': True, 'nutrients': {'kcal': {'v': kcal, 'est': False}, 'p': {'v': 1.0, 'est': False}}}
    r.update(kw)
    return r


def write_lines(path, lines):
    op = gzip.open if path.endswith('.gz') else open
    with op(path, 'wt', encoding='utf-8') as fh:
        fh.write(''.join((x if isinstance(x, str) else json.dumps(x, ensure_ascii=False)) + '\n' for x in lines))


class Wanted(unittest.TestCase):
    def shard(self, **kw):
        d = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, d)
        return K.Shard(K.Http('http://127.0.0.1:9'), 0, 1, os.path.join(d, 's.json'), os.path.join(d, 'd.jsonl.gz'),
                       **kw)

    def test_decisions(self):
        sh = self.shard()
        self.assertTrue(sh.wanted('a/1', 'L1', True))                        # new
        sh.have['a/1'] = rec('a', 1)
        self.assertFalse(sh.wanted('a/1', 'L1', True))                       # held, unchanged
        self.assertFalse(sh.wanted('a/1', '', True))                         # no lastmod to compare
        self.assertTrue(sh.wanted('a/1', 'L2', True))                        # lastmod changed
        self.assertTrue(sh.wanted('a/1', 'L1', False))                       # left its listing
        sh.have['a/2'] = rec('a', 2, parser=1)
        self.assertTrue(sh.wanted('a/2', 'L1', True))                        # an older parser's record
        sh.have['a/3'] = {k: v for k, v in rec('a', 3).items() if k != 'parser'}
        self.assertFalse(sh.wanted('a/3', 'L1', True))                       # the test repo's lines stand
        sh.have['a/4'] = rec('a', 4, gone=True, listed=False)
        self.assertFalse(sh.wanted('a/4', 'L1', False))                      # gone stays gone
        self.assertTrue(sh.wanted('a/4', 'L1', True))                        # back in its listing
        sh.failures['a/5'] = {'status': 500, 'attempts': 1, 'lastmod': 'L1', 'parser': K.PARSER_VERSION}
        self.assertTrue(sh.wanted('a/5', 'L1', True))                        # retryable failure
        sh.failures['a/5']['attempts'] = K.MAX_ATTEMPTS
        self.assertFalse(sh.wanted('a/5', 'L1', True))                       # failed for good
        self.assertTrue(sh.wanted('a/5', 'L2', True))                        # ... until its lastmod moves
        sh.failures['a/5']['parser'] = K.PARSER_VERSION - 1
        self.assertTrue(sh.wanted('a/5', 'L1', True))                        # ... or the parser does
        nonut = {'status': K.NO_NUTRITION, 'attempts': K.MAX_ATTEMPTS, 'lastmod': 'L1', 'parser': K.PARSER_VERSION,
                 'checked_at': '2026-11-01T00:00:00+00:00'}
        sh.failures['a/6'] = dict(nonut)
        self.assertFalse(sh.wanted('a/6', 'L1', True))                       # final no-nutrition
        self.assertTrue(sh.wanted('a/6', 'L2', True))
        sh.failures['a/7'] = dict(nonut, parser=2)
        self.assertTrue(sh.wanted('a/7', 'L1', True))                        # marked before the 0 kcal rule
        sh.have['a/8'] = rec('a', 8, shop_name=None)
        self.assertTrue(sh.wanted('a/8', 'L1', True))                        # a record without its shop's name

    def test_record_then_no_record(self):
        sh = self.shard()
        sh.have['a/1'] = rec('a', 1)
        sh.failures['a/1'] = {'status': K.NO_NUTRITION, 'attempts': 3, 'lastmod': 'L2', 'parser': K.PARSER_VERSION}
        self.assertFalse(sh.wanted('a/1', 'L2', True))                       # turned no-nutrition at this lastmod
        self.assertTrue(sh.wanted('a/1', 'L3', True))
        sh.failures['a/1'] = {'status': 500, 'attempts': 1, 'lastmod': 'L2', 'parser': K.PARSER_VERSION}
        self.assertTrue(sh.wanted('a/1', 'L2', True))                        # failing: retried
        sh.failures['a/1']['attempts'] = K.MAX_ATTEMPTS
        self.assertFalse(sh.wanted('a/1', 'L2', True))                       # failed for good at this lastmod
        sh.have['a/2'] = rec('a', 2, gone=True, listed=False)
        sh.failures['a/2'] = {'status': 404, 'gone': True, 'attempts': 3, 'lastmod': 'L1', 'parser': K.PARSER_VERSION}
        self.assertFalse(sh.wanted('a/2', 'L1', True))                       # listed, its page a 404: once
        self.assertTrue(sh.wanted('a/2', 'L2', True))
        sh.failures['a/3'] = dict(sh.failures['a/2'])
        self.assertFalse(sh.wanted('a/3', 'L1', False))                      # a sitemap-only 404, never held
        sh = self.shard(recheck=True)
        sh.have['a/1'] = rec('a', 1)
        sh.failures['a/1'] = {'status': K.NO_NUTRITION, 'attempts': 3, 'lastmod': 'L2', 'parser': K.PARSER_VERSION}
        self.assertTrue(sh.wanted('a/1', 'L2', True))

    def test_retention_stamps(self):
        # ended_since / gone_since: the first fetch that saw it so, kept by later lines; a current record has neither
        sh = self.shard()
        f = {'name': 'n', 'shop_name': 's', 'genre': None, 'ended': False, 'image_id': None, 'table': True,
             'nutrients': {}}
        with mock.patch.object(K, 'now', return_value='2026-12-01T00:00:00+00:00'):
            self.assertNotIn('ended_since', sh.record('a', '1', 'L1', True, f))
            first = sh.record('a', '1', 'L1', True, dict(f, ended=True))
            self.assertEqual(first['ended_since'], '2026-12-01T00:00:00+00:00')
            sh.have['a/1'] = dict(first, ended_since='2026-10-01T00:00:00+00:00')
            self.assertEqual(sh.record('a', '1', 'L2', False, f)['ended_since'], '2026-10-01T00:00:00+00:00')
            sh.have['a/2'] = rec('a', 2)
            sh.mark_gone('a/2')
            self.assertEqual(sh.have['a/2']['gone_since'], '2026-12-01T00:00:00+00:00')
            sh.have['a/3'] = rec('a', 3, gone_since='2026-09-01T00:00:00+00:00')
            sh.mark_gone('a/3')
            self.assertEqual(sh.have['a/3']['gone_since'], '2026-09-01T00:00:00+00:00')

    def test_switches(self):
        sh = self.shard(recheck=True, refetch_before='2026-11-10')
        sh.failures['a/6'] = {'status': K.NO_NUTRITION, 'attempts': 3, 'lastmod': 'L1', 'parser': K.PARSER_VERSION,
                              'checked_at': '2026-11-12T00:00:00+00:00'}
        self.assertTrue(sh.wanted('a/6', 'L1', True))                        # --recheck-no-nutrition
        sh.have['a/1'] = rec('a', 1, at='2026-11-09T00:00:00+00:00')
        sh.have['a/2'] = rec('a', 2, at='2026-11-11T00:00:00Z')
        self.assertTrue(sh.wanted('a/1', 'L1', True))                        # --refetch-before
        self.assertFalse(sh.wanted('a/2', 'L1', True))


class Compact(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.d)

    def test_first_place_latest_line_idempotent(self):
        src, out, out2 = (os.path.join(self.d, x) for x in ('src', 'out', 'out2'))
        os.makedirs(os.path.join(src, 'state'))
        write_lines(os.path.join(src, 'shard-0.jsonl'), [
            {'shop': 'a', 'id': '9', 'item': {'name': 'v1 line'}},
            dict(rec('a', 2), item={'@type': 'MenuItem'}),
            rec('a', 1),
            rec('a', 2, at='2026-11-02T00:00:00+00:00', kcal=200.0),
            '{"half a line',
            rec('a', 1, at='2026-10-01T00:00:00+00:00', kcal=50.0)])   # older, though later in the file
        with open(os.path.join(src, 'state', 'shard-0.json'), 'w') as fh:
            fh.write('{"products":{}, "shops":{}}\n')
        got = K.compact(src, out, log=lambda m: None)
        self.assertEqual(got, (6, 2, 2))
        with open(os.path.join(out, 'shard-0.jsonl'), encoding='utf-8') as fh:
            lines = [json.loads(l) for l in fh]
        self.assertEqual([(r['id'], r['nutrients']['kcal']['v']) for r in lines], [('2', 200.0), ('1', 100.0)])
        self.assertFalse(any('item' in r for r in lines))
        with open(os.path.join(out, 'state-0.json')) as fh:
            self.assertEqual(fh.read(), '{"products":{}, "shops":{}}\n')   # verbatim
        K.compact(out, out2, log=lambda m: None)
        for f in ('shard-0.jsonl', 'state-0.json'):
            with open(os.path.join(out, f), 'rb') as a, open(os.path.join(out2, f), 'rb') as b:
                self.assertEqual(a.read(), b.read())

    def test_gzip_members(self):
        p = os.path.join(self.d, 'shard-3.jsonl.gz')
        write_lines(p, [rec('a', 1)])
        with gzip.open(p, 'ab') as fh:
            fh.write((json.dumps(rec('a', 1, at='2026-11-03T00:00:00+00:00', kcal=5.0)) + '\n').encode())
        with open(p, 'ab') as fh:
            fh.write(gzip.compress(b'{"shop": "a", "id": "2"')[:-8])   # a member cut short: a killed run
        self.assertEqual(len(K.read_lines(p)), 2)
        self.assertEqual(K.read_dataset(self.d)[('a', '1')]['nutrients']['kcal']['v'], 5.0)


class Files(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.d)
        self.data = os.path.join(self.d, 'shard-0.jsonl.gz')

    def shard(self):
        return K.Shard(K.Http('http://127.0.0.1:9'), 0, 1, os.path.join(self.d, 's.json'), self.data,
                       log=lambda m: None)

    def test_cut_member_repaired(self):
        write_lines(self.data, [rec('a', 1), rec('a', 2)])
        with open(self.data, 'ab') as fh:   # a member a kill cut off
            fh.write(gzip.compress((json.dumps(rec('a', 3)) + '\n' + json.dumps(rec('a', 4)) + '\n').encode())[:-30])
        sh = self.shard()
        sh.append(rec('a', 5))
        sh.save()
        clean = []
        got = K.read_lines(self.data, clean)
        self.assertEqual(clean, [])
        self.assertTrue(all(r is not None for _, r in got))
        self.assertEqual([r['id'] for _, r in got][:2] + [got[-1][1]['id']], ['1', '2', '5'])
        self.assertEqual(len({r['id'] for _, r in got}), len(got))

    def test_stop_mid_save_once(self):
        sh = self.shard()
        sh.append(rec('a', 1))
        sh.append(rec('a', 2))
        real, calls = os.replace, []

        def flaky(a, b):
            calls.append(a)
            if len(calls) == 1:
                raise K.Stop('signal 15', 130)
            real(a, b)
        with mock.patch.object(K.os, 'replace', flaky):
            with self.assertRaises(K.Stop):
                sh.save()
            sh.save()   # run_shard's finally
        sh.save()
        self.assertEqual([r['id'] for _, r in K.read_lines(self.data)], ['1', '2'])


class Diff(unittest.TestCase):
    def test_counts_and_limits(self):
        old = {('a', str(i)): rec('a', i) for i in range(100)}
        new = dict(old)
        new[('a', '0')] = rec('a', 0, kcal=100.5)                   # within 1%
        new[('a', '1')] = rec('a', 1, kcal=120.0)
        new[('a', '2')] = rec('a', 2, name='x')
        new[('a', '3')] = rec('a', 3, gone=True, listed=False)
        del new[('a', '4')]
        new[('b', '1')] = rec('b', 1)
        new[('a', '5')] = rec('a', 5, ended=True)
        new[('a', '6')] = rec('a', 6, nutrients={'kcal': {'v': 100.0, 'est': True}, 'p': {'v': 1.0, 'est': False}})
        df = K.diff(old, new)
        self.assertEqual(df['totals'], {'products_old': 100, 'products_new': 99, 'added': 1, 'gone': 2, 'renamed': 1,
                                        'values_changed': 1, 'est_changed': 1, 'ended_changed': 2})
        self.assertFalse(df['too_big'])
        self.assertEqual(df['shops']['b']['added'], 1)
        for i in range(10, 16):
            del new[('a', str(i))]
        self.assertTrue(K.diff(old, new)['too_big'])                # 8% gone
        new = {k: rec(*k, kcal=1.0) for k in old}
        self.assertTrue(K.diff(old, new)['too_big'])                # every value
        self.assertFalse(K.diff({}, new)['too_big'])                # the first release

    def test_cli(self):
        d = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, d)
        for sub, kcal in (('o', 100.0), ('n', 300.0)):
            os.makedirs(os.path.join(d, sub))
            write_lines(os.path.join(d, sub, 'shard-0.jsonl'), [rec('a', 1, kcal=kcal)])
        out = os.path.join(d, 'diff.json')
        code = K.main(['diff', '--old', os.path.join(d, 'o'), '--new', os.path.join(d, 'n'), '--out', out],
                      log=lambda m: None)
        self.assertEqual(code, 6)
        with open(out) as fh:
            self.assertEqual(json.load(fh)['totals']['values_changed'], 1)


class Coverage(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.d)
        self.state = {'shops': {'a': {'expected': 2, 'ids': ['1', '2'], 'discovered_at': '2026-11-10T00:00:00+00:00'}},
                      'products': {'a/2': {'status': K.NO_NUTRITION, 'attempts': 3, 'lastmod': 'L2', 'parser': 3}},
                      'meta': {'owned': ['a']}}
        self.lines = [rec('a', 1, lastmod='L1'), rec('a', 3, lastmod='L3', listed=False)]
        self.sm = {('a', '1'): 'L1', ('a', '2'): 'L2', ('a', '3'): 'L3'}

    def cov(self, since='2026-11-09T00:00:00Z', shards=1):
        K.write_state(os.path.join(self.d, 'state-0.json'), self.state)
        write_lines(os.path.join(self.d, 'shard-0.jsonl.gz'), self.lines)
        return K.coverage(self.d, self.sm, since, shards)['summary']

    def test_complete(self):
        s = self.cov()
        self.assertTrue(s['complete'], s)
        self.assertEqual((s['products']['fetched'], s['products']['discovered'], s['shops']['tracked']), (1, 2, 1))

    def test_incomplete(self):
        self.assertFalse(self.cov(since='2026-11-11T00:00:00Z')['complete'])          # discovered before since
        self.sm[('a', '1')] = 'L9'
        self.assertFalse(self.cov()['complete'])                                       # lastmod not the sitemap's
        self.sm[('a', '1')] = 'L1'
        self.sm[('a', '4')] = 'L4'
        self.assertFalse(self.cov()['complete'])                                       # sitemap-only, not fetched
        del self.sm[('a', '4')]
        self.state['meta']['owned'].append('b')
        self.assertFalse(self.cov()['complete'])                                       # an index shop untracked
        self.state['meta']['owned'].remove('b')
        self.state['shops']['a']['expected'] = 3
        s = self.cov()
        self.assertFalse(s['complete'])
        self.assertTrue(s['errors'])                                                   # a count mismatch: an error
        self.state['shops']['a']['expected'] = 2
        self.assertFalse(self.cov(shards=2)['complete'])                               # a shard's state missing

    def test_resolved(self):
        self.lines[0] = rec('a', 1, lastmod='L0')    # a record, then a final no-nutrition at the current lastmod
        self.state['products']['a/1'] = {'status': K.NO_NUTRITION, 'attempts': 3, 'lastmod': 'L1', 'parser': 3}
        self.lines[1] = rec('a', 3, lastmod='L3', listed=False, gone=True)   # sitemap-only, its page a 404
        self.state['shops']['b'] = {'expected': 1, 'ids': ['1'], 'discovered_at': '2026-01-01T00:00:00+00:00',
                                    'gone_at': '2026-11-10T00:00:00+00:00'}   # left the site
        s = self.cov()
        self.assertTrue(s['complete'], s)
        self.assertEqual((s['products']['stale_final'], s['products']['sitemap_only_pending']), (1, 0))
        self.assertTrue(s['warnings'])
        self.state['products']['a/1'] = {'status': 500, 'attempts': 3, 'lastmod': 'L1', 'parser': 3}
        self.assertTrue(self.cov()['complete'])                                       # failed for good, held
        self.state['products']['a/1']['attempts'] = 1
        self.assertFalse(self.cov()['complete'])                                      # still being retried
        self.state['products']['a/1']['attempts'] = 3
        self.state['shops']['c'] = {'error': 'more than 500 pages'}
        s = self.cov()
        self.assertFalse(s['complete'])
        self.assertIn('over 500 listing pages', ' '.join(s['errors']))

    def test_cli_strict_and_run_json(self):
        self.cov()
        for n in range(1, K.SHARDS):
            K.write_state(os.path.join(self.d, 'state-%d.json' % n), {'shops': {}, 'products': {}, 'meta': {}})
        with open(os.path.join(self.d, 'run.json'), 'w') as fh:
            json.dump({'since': '2026-11-11T00:00:00Z'}, fh)
        sm = os.path.join(self.d, 'sitemap.json')
        K.write_sitemap_file(sm, self.sm)
        out = os.path.join(self.d, 'coverage.json')
        args = ['coverage', '--dir', self.d, '--sitemap', sm, '--out', out]
        with mock.patch.dict(os.environ, {'GITHUB_STEP_SUMMARY': ''}):
            self.assertEqual(K.main(args, log=lambda m: None), 0)               # incomplete, not --strict
            self.assertEqual(K.main(args + ['--strict'], log=lambda m: None), 1)
            self.assertEqual(K.main(args + ['--strict', '--since', '2026-11-01'], log=lambda m: None), 0)
        with open(out) as fh:
            self.assertTrue(json.load(fh)['summary']['complete'])


# ---------- the fake site ----------
PER_PAGE = 2


class Site:
    """A mutable kalori.jp: shops {slug: (category, [ids])}, products {(slug, id): {kind, name, kcal, lastmod}}, the
    sitemap's extra (unlisted) products, drift (product pages without the table), hits (paths asked)."""

    def __init__(self):
        self.shops = {}
        self.products = {}
        self.unlisted = set()
        self.drift = False
        self.status = None   # every answer's status (429 tests)
        self.queue = []      # the next answers' statuses, then normal ones
        self.retry_after = '0'
        self.no_links = False
        self.closed = {}     # slug: the status its listing answers (a shop that left: 404 or 410)
        self.past_end = 404  # a listing page past the last: its status, or 'redirect' (a 302 to page 1, kalori.jp's
        # since ~12-29), 'repeat' (a 200, the last page again) or 'empty' (a 200 listing no product)
        self.one_page = set()   # shops whose whole menu is on page 1 (kalori.jp's big chains since ~12-29)
        self.stated = {}     # slug: the 全N品 its listing states, when not its count
        self.on_hit = None   # called with each path asked, before it's answered
        self.new_urls = False   # page/N/ a 302 to ?page=N, which serves it (a new URL scheme)
        self.hits = []
        idx = fixture('shops_index.html')
        a = idx.index('<section')
        self.index_head, self.index_tail = idx[:a], '</main></body></html>\n'
        lst = re.sub(r'<a href="/ja/shops/fujisoba/products/\d+/">[^<]*</a>', '', fixture('listing_p1.html'))
        self.listing = re.sub(r'<a href="/ja/shops/fujisoba/products/page/\d+/"[^>]*>.*?</a>', '', lst, flags=re.S)
        self.normal, self.zero, self.nonut = (fixture('product_%s.html' % k) for k in ('normal', 'zero', 'nonut'))
        self.new = {k: fixture('product_%s.html' % k) for k in ('allest', 'mixed')}   # the layout since ~12-20
        self.missing = fixture('listing_404.html')

    def index(self):
        secs = {}
        for slug, (cat, _) in sorted(self.shops.items()):
            secs.setdefault(cat, []).append('<a href="/ja/shops/%s/products/"> <span>%s</span> </a>' % (slug, slug))
        return self.index_head + ''.join(
            '<section id="shop-cat-%s" data-shop-category-section="%s"> <div> <h3>%s</h3> </div> <div> %s </div>'
            ' </section>' % (c, c, c, ''.join(links)) for c, links in secs.items()) + self.index_tail

    def per_page(self, slug):
        return max(1, len(self.shops[slug][1])) if slug in self.one_page else PER_PAGE

    def last_page(self, slug):
        return max(1, -(-len(self.shops[slug][1]) // self.per_page(slug)))

    def listing_page(self, slug, page, blank=False):
        ids, n = self.shops[slug][1], self.per_page(slug)
        chunk = [] if blank else ids[(page - 1) * n:page * n]
        if page > 1 and not chunk and not blank:
            return None
        cards = ''.join('<div><a href="/ja/shops/%s/products/%s/">%s</a></div>' % (slug, i, self.products[(slug, i)]
                                                                                  ['name']) for i in chunk)
        if page * n < len(ids) and not blank:
            cards += '<a href="/ja/shops/%s/products/page/%d/">次へ</a>' % (slug, page + 1)
        h = self.listing.replace('全25品', '全%d品' % self.stated.get(slug, len(ids))).replace('fujisoba', slug)
        i = h.find('<h2>')
        return h if i < 0 or self.no_links else h[:i] + cards + h[i:]

    def product(self, slug, pid):
        p = self.products.get((slug, pid))
        if p is None:
            return None
        if p['kind'] in ('zero', 'nonut'):
            return (self.zero if p['kind'] == 'zero' else self.nonut).replace('kaldi', slug)
        if p['kind'] in self.new:
            return self.new[p['kind']]
        head, body = self.normal.split('</head>', 1)
        body = body.replace('かけそば(うどん)', p['name']).replace('fujisoba', slug)
        body = body.replace('<span> 310 kcal </span>', '<span> %d kcal </span>' % p['kcal'])
        if self.drift:
            body = without_table(body)
        head = re.sub(r'<title>.*?</title>', '<title>%s %dkcal｜カロリー・栄養成分 | 名代富士そば</title>' % (
            p['name'], p['kcal']), head)
        m = re.search(r'<script type="application/ld\+json">(\{[^<]*"MenuItem".*?)</script>', head, re.S)
        item = json.loads(m.group(1))
        item.update(name=p['name'], url='https://kalori.jp/ja/shops/%s/products/%s/' % (slug, pid))
        item['nutrition']['calories'] = '%d kcal' % p['kcal']
        head = head[:m.start(1)] + json.dumps(item, ensure_ascii=False) + head[m.end(1):]
        return head + '</head>' + body

    def sitemap(self, child):
        if not child:
            return ('<?xml version="1.0"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><sitemap>'
                    '<loc>https://kalori.jp/sitemap-0.xml</loc></sitemap></sitemapindex>')
        keys = [(s, i) for s, (_, ids) in self.shops.items() for i in ids] + sorted(self.unlisted)
        return '<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + ''.join(
            '<url><loc>https://kalori.jp/ja/shops/%s/products/%s/</loc><lastmod>%s</lastmod></url>' % (
                s, i, self.products[(s, i)]['lastmod']) for s, i in keys) + '</urlset>'

    def past_the_last(self, slug, page):
        if self.past_end == 'redirect':
            return 302, '/ja/shops/%s/products/' % slug
        if self.past_end == 'repeat':
            return 200, self.listing_page(slug, self.last_page(slug))
        if self.past_end == 'empty':
            return 200, self.listing_page(slug, page, blank=True)
        return self.past_end, self.missing

    def answer(self, path):
        self.hits.append(path)
        if self.on_hit:
            self.on_hit(path)
        if self.queue:
            return self.queue.pop(0), 'slow down'
        if self.status:
            return self.status, 'slow down'
        if path == '/ja/shops/':
            return 200, self.index()
        if path in ('/sitemap-index.xml', '/sitemap-0.xml'):
            return 200, self.sitemap(path != '/sitemap-index.xml')
        q = re.match(r'^/ja/shops/([^/]+)/products/\?page=(\d+)$', path)
        if self.new_urls and q and q.group(1) in self.shops:
            h = self.listing_page(q.group(1), int(q.group(2)))
            return (200, h) if h else self.past_the_last(q.group(1), int(q.group(2)))
        m = re.match(r'^/ja/shops/([^/]+)/products/(?:page/(\d+)/)?$', path)
        if self.new_urls and m and m.group(2) and m.group(1) in self.shops:
            return 302, '/ja/shops/%s/products/?page=%s' % (m.group(1), m.group(2))
        if m and m.group(1) in self.closed:
            return self.closed[m.group(1)], self.missing
        if m and m.group(1) in self.shops:
            h = self.listing_page(m.group(1), int(m.group(2) or 1))
            return (200, h) if h else self.past_the_last(m.group(1), int(m.group(2) or 1))
        m = re.match(r'^/ja/shops/([^/]+)/products/(\d+)/$', path)
        p = m and self.products.get((m.group(1), m.group(2)))
        if p and p.get('status'):
            return p['status'], 'oops'   # 404: a dead page, 500: a broken one
        h = m and self.product(m.group(1), m.group(2))
        return (200, h) if h else (404, self.missing)


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        status, body = self.server.site.answer(self.path)
        data = body.encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.send_header('Content-Length', str(len(data)))
        if status == 429:
            self.send_header('Retry-After', self.server.site.retry_after)
        if 300 <= status < 400:   # a redirect: its body the target
            self.send_header('Location', body)
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *a):
        pass


class FakeSite(unittest.TestCase):
    def setUp(self):
        self.site = Site()
        self.server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        self.server.site = self.site
        threading.Thread(target=self.server.serve_forever, args=(0.05,), daemon=True).start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)
        self.d = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.d)
        env = mock.patch.dict(os.environ, {'KALORI_BASE': 'http://127.0.0.1:%d' % self.server.server_port})
        env.start()
        self.addCleanup(env.stop)
        self.state, self.data = os.path.join(self.d, 'state-0.json'), os.path.join(self.d, 'shard-0.jsonl.gz')
        self.log = []

    def add(self, slug, pid, kind='normal', kcal=500, lastmod='2026-10-01T00:00:00Z', listed=True, cat='gyudon'):
        self.site.products[(slug, pid)] = {'kind': kind, 'name': '品%s' % pid, 'kcal': kcal, 'lastmod': lastmod}
        if listed:
            self.site.shops.setdefault(slug, (cat, []))[1].append(pid)
        else:
            self.site.unlisted.add((slug, pid))

    def menu(self):
        for pid in ('101', '102', '103', '104', '105'):
            self.add('tako-ya', pid, kcal=int(pid) * 5)
        self.add('tako-ya', '106', listed=False)   # sitemap only: discontinued
        self.add('mame-cafe', '201', kcal=250, cat='convenience')
        self.add('mame-cafe', '202', kind='zero', cat='convenience')
        self.add('mame-cafe', '203', kind='nonut', cat='convenience')

    def scrape(self, *extra, state=None, data=None):
        self.site.hits = []
        since = (datetime.now(timezone.utc) + timedelta(seconds=1)).isoformat(timespec='seconds')   # after the last run
        args = ['shard', '0', '--shards', '1', '--total-rate', '1000', '--since', since, '--state',
                state or self.state, '--data', data or self.data, *extra]
        return K.main(args, log=self.log.append)

    def lines(self, data=None):
        return [r for _, r in K.read_lines(data or self.data)]

    def failures(self):
        return K.read_state(self.state)['products']

    def product_hits(self):
        return [h for h in self.site.hits if re.search(r'/products/\d+/$', h)]

    def compacted(self, name):
        out = os.path.join(self.d, name)
        src = os.path.join(self.d, 'src-' + name)
        os.makedirs(src)
        shutil.copy(self.data, src)
        shutil.copy(self.state, src)
        K.compact(src, out, log=lambda m: None)
        with open(os.path.join(out, 'shard-0.jsonl'), 'rb') as fh:
            return out, fh.read()

    def test_crawl_recrawl_change_drift(self):
        self.menu()
        # 1. the first crawl
        self.assertEqual(self.scrape(), 0, self.log)
        got = {r['id']: r for r in self.lines()}
        self.assertEqual(sorted(got), ['101', '102', '103', '104', '105', '106', '201', '202'])
        self.assertEqual(got['102']['nutrients']['kcal'], {'v': 510.0, 'est': True})
        self.assertEqual((got['202']['table'], got['202']['nutrients']['kcal']), (False, {'v': 0.0, 'est': True}))
        self.assertFalse(got['106']['listed'])
        self.assertEqual((got['101']['shop_category'], got['201']['shop_category']), ('gyudon', 'convenience'))
        self.assertTrue(all(r['parser'] == K.PARSER_VERSION and r['url'].startswith(K.CANONICAL) for r in got.values()))
        self.assertEqual(self.failures()['mame-cafe/203']['status'], K.NO_NUTRITION)
        self.assertIn('ウーロン茶', self.failures()['mame-cafe/203']['title'])
        sm = os.path.join(self.d, 'sitemap.json')
        self.assertEqual(K.main(['sitemap', '--out', sm], log=self.log.append), 0)
        cov_dir = os.path.join(self.d, 'cov')
        os.makedirs(cov_dir)
        shutil.copy(self.data, cov_dir)
        shutil.copy(self.state, cov_dir)
        cov = K.coverage(cov_dir, K.load_sitemap_file(sm), None, shards=1)['summary']
        self.assertTrue(cov['complete'], cov)
        out1, c1 = self.compacted('c1')

        # 2. nothing changed: nothing appended, one request a page (the canary the only product page)
        with open(self.data, 'rb') as fh:
            before = fh.read()
        self.assertEqual(self.scrape(), 0, self.log)
        with open(self.data, 'rb') as fh:
            self.assertEqual(fh.read(), before)
        self.assertEqual(len(self.product_hits()), 1)
        self.assertEqual(self.compacted('c2')[1], c1)

        # 3. the site changes: 102 new values (its lastmod moved), 104 off its listing and the sitemap, 204 new;
        # tako-ya lists 4, mame-cafe 4
        self.site.products[('tako-ya', '102')].update(kcal=999, lastmod='2026-11-13T00:00:00Z')
        self.site.shops['tako-ya'][1].remove('104')
        self.add('mame-cafe', '204', kcal=300, cat='convenience')
        n = len(self.lines())
        self.assertEqual(self.scrape(), 0, self.log)
        new = self.lines()[n:]
        self.assertEqual(sorted(r['id'] for r in new), ['102', '104', '204'])
        by = {r['id']: r for r in new}
        self.assertEqual(by['102']['nutrients']['kcal']['v'], 999.0)
        self.assertEqual(by['102']['lastmod'], '2026-11-13T00:00:00Z')
        self.assertEqual((by['104']['gone'], by['104']['listed'], by['104']['nutrients']),
                         (True, False, got['104']['nutrients']))
        hits = self.product_hits()   # the canary, then each changed product once
        self.assertEqual(sorted(hits[1:]), ['/ja/shops/mame-cafe/products/204/', '/ja/shops/tako-ya/products/102/'])
        out3, c3 = self.compacted('c3')
        rows = [json.loads(l) for l in c3.decode().splitlines()]
        self.assertEqual([r['id'] for r in rows], ['201', '202', '101', '102', '103', '104', '105', '106', '204'])
        df = K.diff(K.read_dataset(out1), K.read_dataset(out3))
        self.assertEqual({k: df['totals'][k] for k in ('added', 'gone', 'values_changed')},
                         {'added': 1, 'gone': 1, 'values_changed': 1})
        self.assertEqual(self.scrape(), 0, self.log)   # and settled again
        self.assertEqual(len(self.lines()), n + 3)

        # 4. a layout drift: the product pages lose the table -> 4, nothing recorded, no mark
        self.site.drift = True
        self.site.products[('tako-ya', '101')]['lastmod'] = '2026-11-14T00:00:00Z'
        fails, n = self.failures(), len(self.lines())
        self.assertEqual(self.scrape(), 4, self.log)
        self.assertEqual(self.failures(), fails)
        self.assertEqual(len(self.lines()), n)

    def test_only_shops_none_owned(self):
        """An only_shops round: a shard owning none of them exits 0 (nothing to do), no page fetched, nothing written."""
        self.menu()
        self.assertEqual(self.scrape('--only-shops', 'not-mine'), 0, self.log)
        self.assertEqual((self.lines(), self.product_hits()), ([], []))
        self.assertIn('nothing to do', self.log[-1])

    def test_drift_without_a_canary(self):
        """A first crawl of a drifted site: DRIFT_STREAK drift pages in a row -> 4, nothing marked."""
        self.menu()
        self.site.drift = True
        self.assertEqual(self.scrape('--only-shops', 'tako-ya'), 4, self.log)
        self.assertEqual(self.failures(), {})
        self.assertEqual(self.lines(), [])
        # the pages losing their titles' kcal too (no values anywhere): no record in FIRST_FETCHES -> 4, unmarked
        for pid in range(300, 340):
            self.add('nashi', str(pid), kind='nonut', cat='convenience')
        os.remove(self.state)
        self.assertEqual(self.scrape('--only-shops', 'nashi'), 4, self.log)
        self.assertEqual(self.failures(), {})

    def cover(self):
        sm = os.path.join(self.d, 'sitemap.json')
        K.main(['sitemap', '--out', sm], log=self.log.append)
        d = os.path.join(self.d, 'cov')
        shutil.rmtree(d, ignore_errors=True)
        os.makedirs(d)
        shutil.copy(self.data, d)
        shutil.copy(self.state, d)
        return K.coverage(d, K.load_sitemap_file(sm), None, shards=1)['summary']

    def move(self, slug, pid, **kw):
        self.site.products[(slug, pid)].update(lastmod='2026-11-14T00:00:00Z', **kw)

    def settled(self):
        """A run that asks no product page but the canary, appends nothing."""
        n = len(self.lines())
        self.assertEqual(self.scrape(), 0, self.log)
        self.assertLessEqual(len(self.product_hits()), 1, self.product_hits())
        self.assertEqual(len(self.lines()), n)

    def test_record_turns_no_nutrition_or_fails(self):
        self.menu()
        self.assertEqual(self.scrape(), 0, self.log)
        self.move('tako-ya', '101', kind='nonut')
        self.move('tako-ya', '103', status=500)
        for _ in range(K.MAX_ATTEMPTS):
            self.assertEqual(self.scrape(), 0, self.log)
            self.assertIn('/ja/shops/tako-ya/products/103/', self.product_hits())
        f = self.failures()
        self.assertEqual((f['tako-ya/101']['status'], f['tako-ya/103']['attempts']), (K.NO_NUTRITION, K.MAX_ATTEMPTS))
        self.settled()
        cov = self.cover()
        self.assertTrue(cov['complete'], cov)
        self.assertEqual(cov['products']['stale_final'], 2)

    def test_404_pages(self):
        self.menu()
        self.add('tako-ya', '107', listed=False)
        self.site.products[('tako-ya', '107')]['status'] = 404   # sitemap-only, never a page
        self.assertEqual(self.scrape(), 0, self.log)
        self.move('tako-ya', '106', status=404)   # sitemap-only, held
        self.move('tako-ya', '105', status=404)   # listed, held
        n = len(self.lines())
        self.assertEqual(self.scrape(), 0, self.log)
        new = self.lines()[n:]
        self.assertEqual(sorted((r['id'], r['gone'], r['listed']) for r in new),
                         [('105', True, False), ('106', True, False)])
        self.settled()
        cov = self.cover()
        self.assertTrue(cov['complete'], cov)
        self.assertEqual(cov['products']['sitemap_only_pending'], 0)

    def test_listing_end_410(self):
        """A listing page past the last answered 410 Gone (as a closed shop's: R9d) ends the walk as a 404 does, never
        an error the shop keeps (every run walking it again)."""
        self.site.past_end = 410
        self.menu()
        self.assertEqual(self.scrape(), 0, self.log)
        sh = K.read_state(self.state)['shops']['tako-ya']
        self.assertEqual((sh.get('error'), sh['expected'], len(sh['ids'])), (None, 5, 5))

    def listing_pages(self, slug):
        """The listing pages asked of a shop, in order (a redirect's target too)."""
        pat = re.compile(r'^/ja/shops/%s/products/(?:page/(\d+)/)?$' % re.escape(slug))
        return [int(m.group(1) or 1) for m in map(pat.match, self.site.hits) if m]

    def listing_end(self, past_end, one_page=()):
        """A listing page past the last answered `past_end`: the walk ends there (the shop whole, no error), one page
        past the last asked, and coverage complete."""
        self.site.past_end, self.site.one_page = past_end, set(one_page)
        self.menu()
        self.assertEqual(self.scrape(), 0, self.log)
        shops = K.read_state(self.state)['shops']
        for slug, n in (('tako-ya', 5), ('mame-cafe', 3)):
            sh, last = shops[slug], self.site.last_page(slug)
            self.assertEqual((sh.get('error'), sh.get('crawl'), sh['expected'], len(sh['ids']), sh['pages']),
                             (None, None, n, n, last), slug)
            self.assertEqual(max(self.listing_pages(slug)), last + 1, (slug, self.site.hits))
        cov = self.cover()
        self.assertTrue(cov['complete'], cov)

    def test_listing_end_redirect(self):
        """kalori.jp since ~12-29: a big chain's whole menu on page 1, any page/N/ a 302 to it (a 200 once followed).
        The walk ran on to MAX_PAGES before (7 shops "over 500 listing pages", 429s in their shards)."""
        self.listing_end('redirect', one_page={'tako-ya'})

    def test_listing_end_redirect_paged(self):
        self.listing_end('redirect')

    def test_listing_end_repeat(self):
        """A page past the last answered with the last page again (a 200)."""
        self.listing_end('repeat')

    def test_listing_end_empty(self):
        """A page past the last answered with a listing of no product (a 200)."""
        self.listing_end('empty')

    def test_listing_end_resumes_an_old_crawl(self):
        """A crawl saved mid-runaway before `seen` (ringerhut's at page 492, 12-31): resumed, it ends at its next
        page's redirect, whole."""
        self.site.past_end, self.site.one_page = 'redirect', {'tako-ya'}
        self.menu()
        os.makedirs(self.d, exist_ok=True)
        K.write_state(self.state, {'shops': {'tako-ya': {'error': 'HTTP 429 on page 40', 'crawl': {
            'ids': ['101', '102', '103', '104', '105'], 'next_page': 40, 'pass': 1, 'expected': 5}}},
            'products': {}, 'meta': {}})
        self.assertEqual(self.scrape('--only-shops', 'tako-ya'), 0, self.log)
        sh = K.read_state(self.state)['shops']['tako-ya']
        self.assertEqual((sh.get('error'), sh.get('crawl'), sh['expected'], len(sh['ids'])), (None, None, 5, 5))
        self.assertEqual(self.listing_pages('tako-ya'), [40, 1])   # the one asked, then the redirect's target

    def test_listing_rewalked_in_full(self):
        """A stated total the pages never reach: each of MAX_PASSES passes walks every page (the pass's own ids say
        what's new, not the union's), then the shop is kept with its mismatch."""
        self.site.stated['tako-ya'] = 6
        self.menu()
        self.assertEqual(self.scrape('--only-shops', 'tako-ya'), 0, self.log)
        sh = K.read_state(self.state)['shops']['tako-ya']
        self.assertEqual((sh['expected'], len(sh['ids']), sh['passes']), (6, 5, K.MAX_PASSES))
        self.assertEqual(self.listing_pages('tako-ya'), [1, 2, 3, 4] * K.MAX_PASSES)

    def test_listing_shift_found_on_a_second_pass(self):
        """An item gone from page 1 while page 2 is read: pass 1 misses the one that moved up, pass 2 finds it."""
        self.menu()
        self.site.stated['tako-ya'] = 5
        def shift(path):
            if path == '/ja/shops/tako-ya/products/page/2/' and '101' in self.site.shops['tako-ya'][1]:
                self.site.shops['tako-ya'][1].remove('101')   # 103 moves up to page 1, read already
        self.site.on_hit = shift
        self.assertEqual(self.scrape('--only-shops', 'tako-ya'), 0, self.log)
        sh = K.read_state(self.state)['shops']['tako-ya']
        self.assertEqual((sorted(sh['ids']), sh['passes']), (['101', '102', '103', '104', '105'], 2))

    def test_listing_429_asked_again(self):
        """A 429 on a listing page: the page asked again after the wait, the walk whole (it left the shop cut off, the
        shard's exit 0 and no retry round: 12-31's "coverage incomplete, no round left")."""
        self.menu()
        self.assertEqual(self.scrape(), 0, self.log)   # held, then a new refresh
        asked = []
        def limit(path):
            if path == '/ja/shops/tako-ya/products/page/2/' and not asked:
                asked.append(path)
                self.site.queue = [429]
        self.site.on_hit = limit
        with mock.patch.object(K.time, 'sleep'):
            self.assertEqual(self.scrape(), 0, self.log)
        sh = K.read_state(self.state)['shops']['tako-ya']
        self.assertEqual((sh.get('error'), sh.get('crawl'), len(sh['ids'])), (None, None, 5))
        self.assertEqual(self.listing_pages('tako-ya'), [1, 2, 2, 3, 4])

    def test_listing_cut_off_exit_3(self):
        """A listing page's HTTP error (not a 429): the shard's other work done, then exit 3 (the retry round resumes
        it); the same error on the same page again is left to coverage (exit 0: never 10 rounds a week for a page
        broken for good); the walk, once the page answers, goes on from where it stopped."""
        self.menu()
        broken = {'/ja/shops/tako-ya/products/page/2/'}
        self.site.on_hit = lambda path: setattr(self.site, 'queue', [503]) if path in broken else None
        self.assertEqual(self.scrape(), 3, self.log)
        self.assertIn('listings cut off: tako-ya (HTTP 503 on page 2)', self.log[-1])
        st = K.read_state(self.state)['shops']
        self.assertEqual(st['tako-ya']['crawl']['next_page'], 2)
        self.assertEqual(sorted(r['id'] for r in self.lines()), ['201', '202'])   # mame-cafe's done
        self.assertEqual(self.scrape(), 0, self.log)   # the same cut: coverage's
        self.assertFalse(self.cover()['complete'])
        broken.clear()
        self.assertEqual(self.scrape(), 0, self.log)
        self.assertEqual(self.listing_pages('tako-ya'), [2, 3, 4])
        cov = self.cover()
        self.assertTrue(cov['complete'], cov)

    def test_listing_network_error_asked_again(self):
        """A network error on a listing page: the page asked again (Http's streak bounds it), the walk whole."""
        self.menu()
        real, fails = K.urllib.request.urlopen, ['/ja/shops/tako-ya/products/page/2/'] * 2
        def flaky(req, *a, **kw):
            if fails and urllib.parse.urlsplit(req.full_url).path == fails[0]:
                fails.pop()
                raise urllib.error.URLError('reset')
            return real(req, *a, **kw)
        with mock.patch.object(K.urllib.request, 'urlopen', side_effect=flaky):
            self.assertEqual(self.scrape(), 0, self.log)
        sh = K.read_state(self.state)['shops']['tako-ya']
        self.assertEqual((sh.get('error'), sh.get('crawl'), len(sh['ids'])), (None, None, 5))
        self.assertEqual(sum('net error' in l for l in self.log), 2)
        self.assertEqual(self.listing_pages('tako-ya'), [1, 2, 3, 4])   # (the failed asks never reached the site)

    def test_listing_pages_at_new_urls(self):
        """page/N/ redirected to the same page at a new URL: followed, still pages (a redirect alone never ends the
        walk: else every paged shop would end at page 1, count mismatches)."""
        self.site.new_urls = True
        self.menu()
        self.assertEqual(self.scrape(), 0, self.log)
        sh = K.read_state(self.state)['shops']['tako-ya']
        self.assertEqual((sh.get('error'), sh['expected'], len(sh['ids']), sh['pages'], sh['passes']), (None, 5, 5, 3, 1))

    def test_listing_resumed_with_an_item_gone(self):
        """A crawl from an earlier run holding an id since gone from the listing (a union can't shrink): the re-walk's
        pass, the stated total exactly, is taken (else MAX_PASSES and a count mismatch for the whole refresh)."""
        self.menu()
        old = ['101', '102', '103', '104', '105', '199']
        K.write_state(self.state, {'shops': {'tako-ya': {'error': 'HTTP 503 on page 4', 'crawl': {
            'ids': old, 'seen': old, 'next_page': 4, 'pass': 1, 'expected': 5}}}, 'products': {}, 'meta': {}})
        self.assertEqual(self.scrape('--only-shops', 'tako-ya'), 0, self.log)
        sh = K.read_state(self.state)['shops']['tako-ya']
        self.assertEqual((sorted(sh['ids']), sh['expected'], sh['passes']), (old[:5], 5, 2))

    def test_removed_shop(self):
        self.removed_shop(404)

    def test_removed_shop_410(self):
        """kalori.jp answers a closed shop's listing 410 Gone (pasela, 12-08): removed like a 404, never left
        discovering (the report's coverage --strict red 48133947247, 48216652389)."""
        self.removed_shop(410)

    def removed_shop(self, status):
        self.menu()
        self.assertEqual(self.scrape(), 0, self.log)
        del self.site.shops['mame-cafe']   # off the index, its listing gone, off the sitemap
        self.site.closed['mame-cafe'] = status
        n = len(self.lines())
        self.assertEqual(self.scrape(), 0, self.log)
        self.assertEqual(sorted((r['id'], r['gone']) for r in self.lines()[n:]), [('201', True), ('202', True)])
        self.assertIn('gone_at', K.read_state(self.state)['shops']['mame-cafe'])
        self.settled()
        cov = self.cover()
        self.assertTrue(cov['complete'], cov)
        del self.site.closed['mame-cafe']
        self.add('mame-cafe', '205', cat='convenience')   # back
        self.assertEqual(self.scrape(), 0, self.log)
        self.assertEqual(self.lines()[-1]['id'], '205')

    def test_drift_after_records(self):
        """With data held but no canary to ask: 5 drift pages in a row, then no record in the first 30 -> 4."""
        self.menu()
        for pid in range(300, 335):
            self.add('nashi', str(pid), cat='convenience')
        self.assertEqual(self.scrape(), 0, self.log)
        fails, n = self.failures(), len(self.lines())
        with mock.patch.object(K.Shard, 'canary', return_value=None):
            self.site.drift = True
            for pid in ('101', '102', '103', '104', '105'):
                self.move('tako-ya', pid)
            self.assertEqual(self.scrape('--only-shops', 'tako-ya'), 4, self.log)
            self.assertEqual((self.failures(), len(self.lines())), (fails, n))
            for pid in range(300, 335):
                self.move('nashi', str(pid), kind='nonut')
            self.assertEqual(self.scrape('--only-shops', 'nashi'), 4, self.log)
            self.assertEqual((self.failures(), len(self.lines())), (fails, n))
            self.assertIn('first 30', self.log[-1])

    def test_retry_after(self):
        self.menu()
        self.site.queue, self.site.retry_after = [429], '7'
        slept = []
        http = K.Http(os.environ['KALORI_BASE'], log=self.log.append)
        with mock.patch.object(K.time, 'sleep', slept.append):
            self.assertEqual(http.get('/ja/shops/')[0], 429)
            self.assertEqual(http.get('/ja/shops/')[0], 200)
        self.assertEqual(slept, [7.0])
        self.site.queue = [429]
        http = K.Http(os.environ['KALORI_BASE'], budget_s=60, log=self.log.append)
        late = lambda s: setattr(http, 'deadline', K.time.monotonic() - 1)   # the budget ends during the wait
        with mock.patch.object(K.time, 'sleep', late), self.assertRaises(K.Stop) as e:
            http.get('/ja/shops/')
        self.assertEqual(e.exception.reason, 'time budget')

    def test_listing_without_links(self):
        self.menu()
        self.site.no_links = True   # the stated total still there, the link markup changed
        self.assertEqual(self.scrape(), 4, self.log)
        self.assertEqual(self.site.hits.count('/ja/shops/mame-cafe/products/'), 1)

    def test_listing_drift(self):
        self.menu()
        self.site.listing = '<html><title>x</title></html>'
        self.assertEqual(self.scrape(), 4, self.log)
        self.assertNotIn('ids', K.read_state(self.state)['shops'].get('mame-cafe', {}))

    def test_no_nutrition_cap(self):
        self.add('mame-cafe', '201', cat='convenience')
        for pid in ('202', '203', '204'):
            self.add('mame-cafe', pid, kind='nonut', cat='convenience')
        with mock.patch.object(K, 'NO_NUTRITION_MIN', 1):
            self.assertEqual(self.scrape(), 5, self.log)
        self.assertEqual([k for k, f in self.failures().items() if f['status'] == K.NO_NUTRITION], [])
        self.assertEqual([r['id'] for r in self.lines()], ['201'])   # the record kept

    def test_429(self):
        self.menu()
        self.site.status = 429
        self.assertEqual(self.scrape(), 2, self.log)
        self.assertTrue(os.path.exists(self.state))

    def test_network(self):
        self.menu()
        with mock.patch.object(K, 'MAX_NET_ERRORS', 2), \
                mock.patch.object(K.urllib.request, 'urlopen', side_effect=urllib.error.URLError('down')):
            self.assertEqual(self.scrape(), 3, self.log)
        self.assertTrue(os.path.exists(self.state))

    def test_an_error_page_timing_out_is_a_network_error(self):
        # a 404 whose body read times out: counted as a network error (exit 3 in a row, retried), never a crash (1)
        def slow_404(req, timeout=None):
            e = urllib.error.HTTPError(req.full_url, 404, 'Not Found', {}, io.BytesIO())
            e.read = mock.Mock(side_effect=TimeoutError('The read operation timed out'))
            raise e
        self.menu()
        with mock.patch.object(K, 'MAX_NET_ERRORS', 2), mock.patch.object(K.urllib.request, 'urlopen', side_effect=slow_404):
            self.assertEqual(self.scrape(), 3, self.log)
        self.assertIn('  net error', '\n'.join(self.log))

    def test_crash_and_signal_save_state(self):
        self.menu()
        with mock.patch.object(K.Shard, 'canary', side_effect=ValueError('boom')), \
                contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(self.scrape(), 1)
        self.assertTrue(os.path.exists(self.state))
        os.remove(self.state)
        with mock.patch.object(K.Shard, 'canary', side_effect=lambda: os.kill(os.getpid(), signal.SIGTERM)):
            self.assertEqual(self.scrape(), 130)
        self.assertIn('tako-ya', K.read_state(self.state)['shops'])
        self.assertIs(signal.getsignal(signal.SIGTERM), signal.SIG_DFL)

    def test_budget_and_cap_resume(self):
        self.menu()
        self.assertEqual(self.scrape('--max-requests', '6'), 0, self.log)
        self.assertEqual(self.scrape(), 0, self.log)
        self.assertEqual(sorted(r['id'] for r in self.lines()),
                         ['101', '102', '103', '104', '105', '106', '201', '202'])

    def test_new_layout_crawl(self):
        """The layout since ~12-20 crawled: an all-estimated table all 推定 (「—」 cells no rows), a mixed one some."""
        self.add('udon-ya', '301', kind='allest')
        self.add('udon-ya', '302', kind='mixed')
        self.assertEqual(self.scrape(), 0, self.log)
        got = {r['id']: r for r in self.lines()}
        self.assertEqual({k: n['est'] for k, n in got['301']['nutrients'].items()},
                         dict.fromkeys(('kcal', 'p', 'f', 'c', 'salt'), True))
        self.assertEqual((K.table_shape(got['302']), got['302']['nutrients']['salt']), ('mixed', {'v': 5.5, 'est': False}))

    # ---------- the canary ----------
    STAND_IN = '2764932'   # listing_p1's first product: a gone canary's stand-in in its shop

    def canary_index(self, shops):
        return fixture('shops_index.html').replace('</section>', ''.join(
            '<a href="/ja/shops/%s/products/">%s</a>' % (s, s) for s in shops) + '</section>', 1)

    def canary(self, change=None):
        """K.main(['canary']) on a kalori.jp of the canary's pages: the index with every canary shop, each its listing
        (listing_p1's), each CANARY product (and its stand-in) a page of its shape (est the all-estimated header, mixed,
        official the drink); `change` {path: (status, body), or None: no page} -> (code, log, paths asked)."""
        shops = list(dict.fromkeys(s for pool in K.CANARY.values() for s, _ in pool))
        like = {'est': fixture('product_allest.html'), 'mixed': fixture('product_mixed.html'),
                'official': fixture('product_drink.html')}
        pages = {'/ja/shops/': (200, self.canary_index(shops))}
        for shape, pool in K.CANARY.items():
            for s, pid in pool:
                pages[K.listing_path(s)] = (200, fixture('listing_p1.html').replace('fujisoba', s))
                pages[K.product_path(s, pid)] = pages[K.product_path(s, self.STAND_IN)] = (200, like[shape])
        pages.update(change or {})
        hits, log = [], []
        self.site.answer = lambda p: hits.append(p) or pages.get(p) or (404, fixture('listing_404.html'))
        return K.main(['canary'], log=log.append), log, hits

    def test_canary(self):
        """A product page of each shape that shows it: 0, in 5 requests (the index, a listing, 3 products)."""
        code, log, hits = self.canary()
        self.assertEqual(code, 0, log)
        self.assertEqual(hits, ['/ja/shops/', '/ja/shops/fujisoba/products/'] + [
            K.product_path(*pool[0]) for pool in K.CANARY.values()])
        self.assertEqual([l for l in log if 'canary' in l and not l.startswith('canary ok')], [])
        idx = self.canary_index([s for pool in K.CANARY.values() for s, _ in pool if s != 'fujisoba'])
        code, log, hits = self.canary({'/ja/shops/': (200, idx)})   # fujisoba off the index: the next one's listing
        self.assertEqual((code, hits[1]), (0, '/ja/shops/sukesan-udon/products/'), log)

    def test_canary_drift(self):
        """The 12-22 failure (the all-estimated header unread: every est page reads official, its FAQ saying est):
        two strikes, 4, nothing more asked; a row lost to the next cell (the table against its JSON-LD) alike."""
        est = [K.product_path(*k) for k in K.CANARY['est']]
        with mock.patch.object(K, 'ALL_EST', re.compile('(?!)')):
            code, log, hits = self.canary()
        self.assertEqual((code, hits[2:]), (4, est[:2]), log)
        self.assertIn('official values (expected est), its FAQ says est', log[-1])
        before = re.compile(r'>\s*(カロリー|タンパク質|脂質|炭水化物|糖質|食物繊維|塩分)\s*<(.*?)(?:kcal|g)\s*<', re.S)
        with mock.patch.object(K, 'ROW', before):
            code, log, _ = self.canary()
        self.assertEqual(code, 4, log)
        self.assertIn('salt not shown, its JSON-LD 4.5', log[-1])
        # pages without a record (the table gone, no shop name) are strikes too
        code, log, _ = self.canary({est[0]: (200, without_table(fixture('product_normal.html'))),
                                    est[1]: (200, nameless(fixture('product_normal.html')))})
        self.assertEqual(code, 4, log)

    def test_canary_item_gone(self):
        """A canary gone (404, sent elsewhere): warned, its shop's first other listed product stands in; none of a shape
        left: 1, CANARY needs new ones (never drift)."""
        (s1, p1), (s2, p2), _ = K.CANARY['est']
        code, log, hits = self.canary({K.product_path(s1, p1): None})
        self.assertEqual(code, 0, log)
        self.assertEqual(hits[2:4], [K.product_path(s1, p1), K.product_path(s1, self.STAND_IN)])
        self.assertEqual(hits.count(K.listing_path(s1)), 1)   # (the listing read once)
        self.assertIn('gone (HTTP 404): its stand-in %s/%s' % (s1, self.STAND_IN), ' '.join(log))
        code, log, hits = self.canary({K.product_path(s1, p1): (301, K.listing_path(s1))})
        self.assertEqual(code, 0, log)
        self.assertIn('gone (sent to %s)' % K.listing_path(s1), ' '.join(log))
        code, log, hits = self.canary({K.product_path(s1, p1): None, K.product_path(s1, self.STAND_IN): None})
        self.assertEqual(code, 0, log)
        self.assertIn(K.product_path(s2, p2), hits)
        # a stand-in in another shape is no strike: its shape was a guess
        code, log, _ = self.canary({K.product_path(s1, p1): None,
                                    K.product_path(s1, self.STAND_IN): (200, fixture('product_drink.html'))})
        self.assertEqual(code, 0, log)
        gone = {K.product_path(*k): None for k in K.CANARY['est']}
        gone.update({K.listing_path(s): None for s, _ in K.CANARY['est']})
        code, log, _ = self.canary(gone)
        self.assertEqual(code, 1, log)
        self.assertIn('no live canary for est (est gone, gone, gone)', log[-1])

    def test_canary_item_changed(self):
        """A canary in another shape its FAQ says too (official values published): warned, no strike; one its FAQ
        doesn't say: a strike, warned, passing alone; two: drift."""
        m1, m2 = (K.product_path(*k) for k in K.CANARY['mixed'][:2])
        official = fixture('product_mixed.html').replace('<span title="AIによる推定値">推定</span>', '').replace(
            '一部の項目は夢庵の公式の値、「推定」と表示した項目は AI による推定値です。', '夢庵が公式に公開している栄養成分の値です。')
        code, log, hits = self.canary({m1: (200, official)})
        self.assertEqual(code, 0, log)
        self.assertIn(m2, hits)
        self.assertIn('the item changed', ' '.join(log))
        self.assertNotIn('strike', ' '.join(log))
        drink = (200, fixture('product_drink.html'))
        code, log, _ = self.canary({m1: drink})
        self.assertEqual(code, 0, log)
        self.assertIn('strike 1, ', ' '.join(log))
        code, log, _ = self.canary({m1: drink, K.product_path(*K.CANARY['est'][0]): drink})
        self.assertEqual(code, 4, log)

    def test_canary_errors(self):
        """The site's errors (an error status, an empty page, the network) are 3, never drift; an index or listing that
        answers but doesn't parse is 4."""
        est = [K.product_path(*k) for k in K.CANARY['est']]
        self.assertEqual(self.canary({est[0]: (503, 'busy')})[0], 0)   # the next asked
        self.assertEqual(self.canary({p: (503, 'busy') for p in est[:2]} | {est[2]: (200, '')})[0], 3)
        self.assertEqual(self.canary({'/ja/shops/': (503, 'busy')})[0], 3)
        self.assertEqual(self.canary({'/ja/shops/': (200, '<html><title>x</title></html>')})[0], 4)
        self.assertEqual(self.canary({'/ja/shops/fujisoba/products/': (200, '<html><title>全25品</title></html>')})[0], 4)
        with mock.patch.object(K.urllib.request, 'urlopen', side_effect=urllib.error.URLError('down')):
            self.assertEqual(self.canary()[0], 3)


class Import(unittest.TestCase):
    def test_no_side_effects(self):
        self.assertIs(signal.getsignal(signal.SIGINT), signal.default_int_handler)
        self.assertEqual(K.UA, 'Mozilla/5.0 (compatible; personal-poller; +https://github.com/waymu/fitness)')


if __name__ == '__main__':
    unittest.main()
