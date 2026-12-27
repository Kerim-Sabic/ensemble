# Makes the folder for the proof of "ask your folder": 200 invented documents, German and English mixed, and
# questions.json with the right place for each of the 60 questions. The place of an answer in a PDF is read back with
# PyMuPDF, which has nothing to do with the app's own reader.
#
#   python scripts/proof/folder/make.py <an empty folder>      (needs reportlab, PyMuPDF, openpyxl, python-pptx, Pillow)
#
# Then <folder>/docs holds the documents and <folder>/questions.json the questions.
import csv, datetime, html, io, json, random, shutil, subprocess, sys, zipfile
from email.message import EmailMessage
from pathlib import Path
from xml.sax.saxutils import escape

import fitz
from openpyxl import Workbook
from pptx import Presentation
from pptx.util import Inches
from PIL import Image, ImageDraw, ImageFont
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import cm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import BaseDocTemplate, Frame, PageTemplate, Paragraph, Spacer, Table, TableStyle

sys.path.insert(0, str(Path(__file__).parent))
from keys import ABSENT, D, DOCX, EML, FOUND, OTHER, PDF, PPTX, XLSX
from small import clauses, which

OUT = Path(sys.argv[1]).resolve()
DOCS = OUT / 'docs'
if DOCS.exists() and any(DOCS.iterdir()):
    sys.exit(f'{DOCS} is not empty')
rng = random.Random(2110)
FONTS = 'C:/Windows/Fonts/'
for name, file in (('Arial', 'arial.ttf'), ('Georgia', 'georgia.ttf'), ('Calibri', 'calibri.ttf')):
    pdfmetrics.registerFont(TTFont(name, FONTS + file))


def at(path):
    p = DOCS / path
    p.parent.mkdir(parents=True, exist_ok=True)
    return p


def filled(d):
    kind = which(d.path)
    # Contracts and reports are as long as real ones: the answer is one of many pages.
    long = 4 if d in PDF else 2 if d.kind in ('rl', 'rl2', 'fz', 'cr', 'docx') else 1
    return [(h, [x for p in ps for x in (clauses(rng, kind, d.lang, p * long) if isinstance(p, int) else [p])]) for h, ps in d.parts]


# ───────────── PDF ─────────────

def pdf_reportlab(d, target=None, columns=1):
    font = rng.choice(['Helvetica', 'Arial', 'Georgia', 'Calibri', 'Times-Roman'])
    size = rng.choice([10, 10.5, 11])
    body = ParagraphStyle('b', fontName=font, fontSize=size, leading=size * 1.4, spaceAfter=7, alignment=4 if rng.random() < .5 else 0)
    head = ParagraphStyle('h', parent=body, fontSize=size + 2.5, leading=size * 1.8, spaceBefore=10, alignment=0)
    top = ParagraphStyle('t', parent=head, fontSize=17, leading=24, spaceAfter=14)
    flow = [Paragraph(escape(d.title), top)]
    for i, (h, ps) in enumerate(filled(d), 1):
        flow.append(Paragraph(f'§ {i} {escape(h)}' if d.lang == 'de' else f'{i}. {escape(h)}', head))
        flow += [Paragraph(f'({k}) {escape(p)}' if d.lang == 'de' else escape(p), body) for k, p in enumerate(ps, 1)]
    buf = target or str(at(d.path))
    w, h = A4
    def foot(c, doc):
        c.setFont('Helvetica', 8)
        c.drawString(2 * cm, 1.2 * cm, d.title)
        c.drawRightString(w - 2 * cm, 1.2 * cm, f'Seite {doc.page}' if d.lang == 'de' else f'Page {doc.page}')
    cw = (w - 4 * cm - (columns - 1) * .8 * cm) / columns
    frames = [Frame(2 * cm + i * (cw + .8 * cm), 2 * cm, cw, h - 4.2 * cm, id=f'f{i}', leftPadding=0, rightPadding=0) for i in range(columns)]
    doc = BaseDocTemplate(buf, pagesize=A4, title=d.title, pageCompression=rng.choice([0, 1, 1]))
    doc.addPageTemplates(PageTemplate(id='p', frames=frames, onPage=foot))
    doc.build(flow)


def pdf_fitz(d):
    css = f'* {{font-family: {rng.choice(["sans-serif", "serif"])}; font-size: {rng.choice([10, 11])}pt}} h1 {{font-size: 17pt}} h2 {{font-size: 13pt}} p {{margin-bottom: 7pt}}'
    page = f'<h1>{html.escape(d.title)}</h1>' + ''.join(f'<h2>{i} {html.escape(h)}</h2>' + ''.join(f'<p>{html.escape(p)}</p>' for p in ps) for i, (h, ps) in enumerate(filled(d), 1))
    story, buf = fitz.Story(html=page, user_css=css), io.BytesIO()
    writer, more = fitz.DocumentWriter(buf), 1
    while more:
        dev = writer.begin_page(fitz.paper_rect('a4'))
        more, _ = story.place(fitz.paper_rect('a4') + (56, 56, -56, -56))
        story.draw(dev)
        writer.end_page()
    writer.close()
    doc = fitz.open('pdf', buf.getvalue())
    doc.set_metadata({'title': d.title})
    # Written the modern way: objects packed into streams, and a cross-reference that is a stream too.
    doc.save(at(d.path), garbage=3, deflate=True, use_objstms=1)


chromium = []
def pdf_chromium(d):
    page = f'<!doctype html><meta charset=utf-8><title>{html.escape(d.title)}</title><style>body{{font:{rng.choice(["11pt Georgia", "10.5pt Segoe UI", "11pt Verdana"])};line-height:1.45}}h1{{font-size:20pt}}</style><h1>{html.escape(d.title)}</h1>'
    page += ''.join(f'<h2>{i}. {html.escape(h)}</h2>' + ''.join(f'<p>{html.escape(p)}</p>' for p in ps) for i, (h, ps) in enumerate(filled(d), 1))
    chromium.append((page, str(at(d.path))))


def invoice(d):
    m, de = d.meta, d.lang == 'de'
    f = rng.choice(['Helvetica', 'Arial', 'Calibri'])
    st = ParagraphStyle('b', fontName=f, fontSize=10, leading=14, spaceAfter=6)
    big = ParagraphStyle('t', parent=st, fontSize=16, leading=22, spaceAfter=10)
    flow = [Paragraph(escape(m['seller']), big), Paragraph('Talbach &amp; Söhne GmbH<br/>Lindenallee 14' if de else 'Talbach &amp; Sons<br/>8 Cooper Wharf, Bristol', st), Spacer(1, 12),
            Paragraph(('Rechnung Nr. ' if de else 'Invoice no. ') + m['no'], big), Paragraph(('Datum: ' if de else 'Date: ') + m['date'], st)]
    rows = [['Leistung', 'Menge', 'Betrag EUR'] if de else ['Description', 'Quantity', 'Amount GBP']] + [[Paragraph(escape(a), st), b, c] for a, b, c in m['rows']]
    rows += [['Summe netto' if de else 'Net', '', m['net']], ['Umsatzsteuer 19 %' if de else 'VAT 20 %', '', m['vat']], ['Rechnungsbetrag' if de else 'Total due', '', m['total']]]
    flow.append(Table(rows, colWidths=[10 * cm, 2.5 * cm, 3.5 * cm], style=TableStyle([('FONTNAME', (0, 0), (-1, -1), f), ('LINEBELOW', (0, 0), (-1, 0), 1, '#444444'), ('ALIGN', (1, 0), (-1, -1), 'RIGHT'), ('LINEABOVE', (0, -3), (-1, -3), .5, '#888888')])))
    flow += [Spacer(1, 14)] + [Paragraph(escape(p), st) for p in clauses(rng, 'contract', d.lang, 2)]
    doc = BaseDocTemplate(str(at(d.path)), pagesize=A4, title=d.title)
    doc.addPageTemplates(PageTemplate(id='p', frames=[Frame(2 * cm, 2 * cm, A4[0] - 4 * cm, A4[1] - 4 * cm)]))
    doc.build(flow)


def scan(path, lines):
    img = Image.new('L', (1240, 1754), 244)
    dr, f = ImageDraw.Draw(img), ImageFont.truetype(FONTS + 'times.ttf', 30)
    for i, l in enumerate(lines):
        dr.text((140, 160 + i * 46), l, fill=40, font=f)
    img = img.rotate(rng.uniform(-1, 1), fillcolor=244)
    img.save(at(path), 'PDF', resolution=150)


# ───────────── Office ─────────────

NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
def docx(d):
    """By hand, as Word writes it: words cut into several runs, headings by style, page breaks where Word noted them."""
    de = d.lang == 'de'
    def run(t):
        cut = rng.randint(1, max(1, len(t) - 1))
        a, b = t[:cut], t[cut:]
        one = lambda s: f'<w:r><w:rPr><w:lang w:val="{"de-DE" if de else "en-GB"}"/></w:rPr><w:t xml:space="preserve">{escape(s)}</w:t></w:r>' if s else ''
        return one(a) + '<w:proofErr w:type="spellStart"/>' + one(b)
    name = 'berschrift' if de else 'Heading'
    body, used = [f'<w:p><w:pPr><w:pStyle w:val="Titel"/></w:pPr>{run(d.title)}</w:p>'], 0
    for h, ps in filled(d):
        if h:
            body.append(f'<w:p><w:pPr><w:pStyle w:val="{name}1"/></w:pPr>{run(h)}</w:p>')
        for p in ps:
            used += len(p)
            brk = ''
            if used > 2400:
                used, brk = 0, '<w:r><w:lastRenderedPageBreak/></w:r>'
            body.append(f'<w:p>{brk}{run(p)}</w:p>')
    if rng.random() < .5:
        cell = lambda t: f'<w:tc><w:tcPr><w:tcW w:w="3000" w:type="dxa"/></w:tcPr><w:p>{run(t)}</w:p></w:tc>'
        body.append('<w:tbl><w:tblPr/>' + ''.join(f'<w:tr>{cell(a)}{cell(b)}</w:tr>' for a, b in ([('Ort', 'Leipzig'), ('Fassung', '2')] if de else [('Place', 'Bristol'), ('Version', '2')])) + '</w:tbl>')
    styles = f'<w:styles {NS}><w:style w:type="paragraph" w:styleId="Titel"><w:name w:val="Title"/></w:style><w:style w:type="paragraph" w:styleId="{name}1"><w:name w:val="heading 1"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr></w:style></w:styles>'
    with zipfile.ZipFile(at(d.path), 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>')
        z.writestr('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
        z.writestr('word/_rels/document.xml.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>')
        z.writestr('word/styles.xml', '<?xml version="1.0" encoding="UTF-8"?>' + styles)
        z.writestr('word/document.xml', f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document {NS}><w:body>{"".join(body)}<w:sectPr/></w:body></w:document>')


def pptx(d):
    pr = Presentation()
    s = pr.slides.add_slide(pr.slide_layouts[0])
    s.shapes.title.text = d.title
    for h, ps in d.parts:
        s = pr.slides.add_slide(pr.slide_layouts[1])
        s.shapes.title.text = h
        s.placeholders[1].text = '\n'.join(ps)
        if rng.random() < .4:
            s.notes_slide.notes_text_frame.text = clauses(rng, 'business', d.lang, 1)[0]
    pr.save(at(d.path))


def book(path, sheets):
    wb = Workbook()
    wb.remove(wb.active)
    for name, rows in sheets:
        ws = wb.create_sheet(name)
        for r in rows:
            ws.append(r)
        for c in ws['A']:
            if isinstance(c.value, datetime.date):
                c.number_format = 'DD.MM.YYYY'
    wb.save(at(path))


FIRST = ['Mara', 'Ike', 'Priya', 'Jonas', 'Elif', 'Tomasz', 'Signe', 'Carlo', 'Hanne', 'Luka', 'Ruth', 'Omar']
LAST = ['Brandt', 'Keller', 'Raman', 'Novak', 'Demir', 'Wieczorek', 'Moreau', 'Holt', 'Petersen', 'Quandt', 'Sorel', 'Yilmaz']
person = lambda: f'{rng.choice(FIRST)} {rng.choice(LAST)}'
FIRMS = ['Alder & Finch', 'Bergmann Beschläge', 'Corvo Tools', 'Drehwerk Sachsen', 'Elmtree Hardware', 'Fichte Bau', 'Grant Joinery', 'Holzhof Ritter', 'Iris Interiors', 'Kestrel Outdoor', 'Lodestar Marine', 'Möbelwerk Zander',
         'Northgate Doors', 'Ofenbau Sievers', 'Pinecrest Homes', 'Quell Innenausbau', 'Rowan Kitchens', 'Schreinerei Tamm', 'Tischlerei Uhl', 'Umbra Lighting', 'Velo Werkstatt', 'Wharfside Boats', 'Yardley Fencing', 'Zimmerei Oertel']
GOODS_EN = ['Hinge', 'Door handle', 'Claw hammer', 'Chisel', 'Spirit level', 'Wood screw', 'Drawer runner', 'Hex key set', 'Pipe clamp', 'Socket set', 'Pliers', 'Measuring tape', 'Saw blade', 'Drill bit', 'Work gloves', 'Shelf bracket']
GOODS_DE = ['Scharnier', 'Türgriff', 'Hammer', 'Stechbeitel', 'Wasserwaage', 'Holzschraube', 'Schubladenauszug', 'Innensechskantsatz', 'Rohrzwinge', 'Steckschlüsselsatz', 'Zange', 'Maßband', 'Sägeblatt', 'Bohrer', 'Arbeitshandschuhe', 'Regalwinkel']


def xlsx(d):
    if d.kind == 'budget':
        marketing = [['Position', 'Verantwortlich', 'Betrag EUR'], ['Anzeigen und Netz', person(), 38000], ['Messen und Ausstellungen', person(), 46500], ['Druck und Kataloge', person(), 17200], ['Fotos', person(), 6400], ['Summe', '', 108100]]
        it = [['Position', 'Verantwortlich', 'Betrag EUR'], ['Lizenzen', person(), 21000], ['Geräte', person(), 15500], ['Betreuung', person(), 12800]]
        staff = [['Position', 'Verantwortlich', 'Betrag EUR'], ['Schulungen', person(), 9000], ['Stellenanzeigen', person(), 5200]]
        return book(d.path, [('Marketing', marketing), ('IT', it), ('Personal', staff)])
    if d.kind == 'stock':
        rows = [['Article no.', 'Description', 'Shelf', 'In stock', 'Unit price GBP']]
        for i in range(640):
            rows.append([f'A{10000 + i}', f'{rng.choice(GOODS_EN)} {rng.choice(["steel", "brass", "black", "zinc"])} {rng.randint(3, 60)} mm', f'{rng.choice("ABDEF")}-{rng.randint(1, 40)}', rng.randint(0, 900), round(rng.uniform(.4, 80), 2)])
        rows[417] = ['A10416', 'Torque wrench 40-200 Nm', 'C-14', 11, 74.5]
        return book(d.path, [('Stock', rows)])
    if d.kind == 'revenue':
        rows = [['Kunde', 'Land', 'Umsatz 2024 EUR', 'Umsatz 2025 EUR']] + [[f, rng.choice(['DE', 'GB', 'NO', 'AT']), rng.randint(4, 200) * 1000 + rng.randint(0, 999), rng.randint(4, 200) * 1000 + rng.randint(0, 999)] for f in FIRMS]
        return book(d.path, [('Umsatz', rows)])
    if d.kind == 'fleet':
        rows = [['Plate', 'Vehicle', 'Driver', 'Mileage km', 'Next inspection (MOT / TÜV)']]
        for plate, car in [('L-NW 118', 'Van'), ('L-NW 230', 'Estate car'), ('L-NW 482', 'Van'), ('L-NW 517', 'Truck 7.5 t'), ('BX71 KLO', 'Van'), ('BX73 RTE', 'Small car')]:
            rows.append([plate, car, person(), rng.randint(8, 190) * 1000, f'{rng.choice(["March", "August", "October"])} 2027' if plate != 'L-NW 482' else 'November 2026'])
        return book(d.path, [('Vehicles', rows)])
    if d.kind == 'shifts':
        rows = [['Datum', 'Frühschicht', 'Spätschicht']] + [[datetime.date(2026, 6, k), person(), person()] for k in range(1, 31) if datetime.date(2026, 6, k).weekday() < 6]
        return book(d.path, [('Juni', rows)])
    rows = [['Project', 'Responsible', 'Start', 'End', 'State']] + [[p, person(), f'{rng.randint(1, 6)}/2026', f'{rng.randint(7, 12)}/2026', rng.choice(['open', 'running', 'done'])] for p in ['Dealer portal', 'Packaging redesign', 'Shelf labels', 'New catalogue', 'Stock count', 'Showroom lights']]
    book(d.path, [('Projects', rows)])


# ───────────── mails and plain files ─────────────

def eml(d):
    m, msg = d.meta, EmailMessage()
    msg['From'], msg['To'], msg['Subject'], msg['Date'] = m['sender'], 'Talbach Office <office@talbach.example>', d.title, m['date']
    text = '\n\n'.join(p for _, ps in filled(d) for p in ps)
    if d.kind == 'html-eml':
        msg.set_content('<html><body style="font-family:Arial">' + ''.join(f'<p>{html.escape(p)}</p>' for p in text.split('\n\n')) + '</body></html>', subtype='html', cte='quoted-printable')
    else:
        msg.set_content(text, cte=m.get('enc', 'quoted-printable'))
    if d.kind == 'att-eml':
        buf = io.BytesIO()
        pdf_reportlab(D(m['attachment'], 'rl', d.lang, 'Angebot Klimaanlage', m['body']), buf)
        msg.add_attachment(buf.getvalue(), maintype='application', subtype='pdf', filename=m['attachment'])
    at(d.path).write_bytes(msg.as_bytes())


def plain(d):
    parts = filled(d)
    if d.kind == 'md':
        t = f'# {d.title}\n\n' + '\n\n'.join(f'## {h}\n\n' + '\n\n'.join(ps) for h, ps in parts)
    elif d.kind == 'html':
        t = f'<!doctype html><html><head><meta charset="utf-8"><title>{html.escape(d.title)}</title><style>p{{margin:0}}</style></head><body><h1>{html.escape(d.title)}</h1>' + ''.join(f'<h2>{html.escape(h)}</h2>' + ''.join(f'<p>{html.escape(p)}</p>' for p in ps) for h, ps in parts) + '<script>var unseen = "never text"</script></body></html>'
    else:
        t = d.title + '\n\n' + '\n'.join(p for _, ps in parts for p in ps)
    at(d.path).write_text(t + '\n', encoding='utf-8')


MAKE = dict(rl=pdf_reportlab, rl2=lambda d: pdf_reportlab(d, columns=2), fz=pdf_fitz, cr=pdf_chromium, inv=invoice, docx=docx, pptx=pptx, eml=eml, md=plain, html=plain, txt=plain)
MAKE.update({'html-eml': eml, 'att-eml': eml}, **{k: xlsx for k in ('budget', 'stock', 'revenue', 'fleet', 'shifts', 'timeline')})
keys = PDF + DOCX + XLSX + PPTX + EML + OTHER
for d in keys:
    MAKE[d.kind](d)

# ───────────── the other 151: what lies around in every such folder ─────────────
more = []
def add(path, kind, lang, title, parts, **meta):
    more.append(path)
    MAKE[kind](D(path, kind, lang, title, parts, meta))

money = lambda x, de: f'{x:,.2f}'.replace(',', '_').replace('.', ',').replace('_', '.') if de else f'{x:,.2f}'
WORK_DE = ['Reinigung der Büroräume', 'Heizungswartung', 'Elektroarbeiten', 'Glasreinigung', 'Winterdienst', 'Papier und Toner', 'Fracht nach Bristol', 'Reparatur Rolltor', 'Schilder', 'Schlosserarbeiten', 'Gartenpflege', 'Kaffee und Wasser']
WORK_EN = ['Office cleaning', 'Boiler repair', 'Electrical work', 'Window cleaning', 'Paper and toner', 'Freight to Leipzig', 'Repair of the front door', 'Signs', 'Garden work', 'Coffee and water', 'Courier service', 'Pest control']
MONTH_DE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September']
MONTH_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September']
SELLER = ['Kranz', 'Sommerfeld', 'Tilly', 'Ebner', 'Vogt', 'Marlow', 'Hillcrest', 'Oakley', 'Paget', 'Sutter', 'Lenz', 'Weir']
for i in range(44):
    de = i % 5 < 3
    work = rng.sample(WORK_DE if de else WORK_EN, 2)
    sums = [rng.randint(60, 2400) for _ in work]
    net = sum(sums)
    no = f'{rng.randint(2025, 2026)}-{1000 + i * 7}'
    add(f'{"Rechnungen/Rechnung" if de else "Invoices/Invoice"}_{no}_{SELLER[i % 12]}.pdf', 'inv', 'de' if de else 'en', f'{"Rechnung" if de else "Invoice"} {no}', [],
        seller=f'{SELLER[i % 12]} {"Dienstleistungen" if de else "Services"}', no=no, date=f'{rng.randint(1, 28)}{"." if de else ""} {rng.choice(MONTH_DE if de else MONTH_EN)} 2026',
        rows=[(w, '1', money(s, de)) for w, s in zip(work, sums)], net=money(net, de), vat=money(net * (.19 if de else .2), de), total=money(net * (1.19 if de else 1.2), de))
SMALL_DE = [('Reinigungsvertrag', 'Die Reinigung der Büroräume erfolgt dreimal wöchentlich nach 18 Uhr.'), ('Winterdienstvertrag', 'Schnee wird werktags bis 7 Uhr geräumt.'), ('Wachdienstvertrag', 'Das Lager wird nachts zweimal zu wechselnden Zeiten angefahren.'), ('Wartungsvertrag Heizung', 'Der Kessel wird jedes Jahr vor Beginn der Heizperiode gewartet und eingestellt.'),
            ('Wartungsvertrag Rolltore', 'Die Rolltore werden zweimal im Jahr geprüft.'), ('Mietvertrag Garage', 'Vermietet wird ein Stellplatz in der Garage Uferweg 9 für 70 Euro im Monat.'), ('Mietvertrag Container', 'Der Container steht bis zum Jahresende auf dem Hof.'), ('Leasingvertrag Transporter', 'Die monatliche Rate für den Transporter beträgt 329 Euro bei 25.000 Kilometern im Jahr.')]
SMALL_EN = [('Cleaning agreement', 'The showroom is cleaned every weekday before 8 am.'), ('Alarm monitoring agreement', 'The control room calls the keyholder within three minutes.'), ('Water cooler rental', 'Two water coolers are rented for 22 pounds a month each.'), ('Supply agreement Corvo Tools', 'Corvo Tools delivers chisels and saw blades every second Tuesday.'),
            ('Distribution agreement Elmtree', 'Elmtree Hardware sells the range in Wales.'), ('Consultancy agreement', 'The consultant works up to six days a month.')]
for i, (t, line) in enumerate(SMALL_DE + SMALL_EN):
    de = i < len(SMALL_DE)
    heads = ['Gegenstand', 'Leistungen', 'Vergütung', 'Laufzeit', 'Schlussbestimmungen'] if de else ['Subject', 'Services', 'Payment', 'Term', 'General']
    term = f'Der Vertrag läuft {rng.randint(12, 36)} Monate und kann mit einer Frist von {rng.choice(["vier Wochen", "drei Monaten", "sechs Wochen"])} gekündigt werden.' if de else f'The agreement runs for {rng.randint(12, 36)} months and can be ended with {rng.choice(["four weeks", "three months"])} of notice.'
    add(f'{"Vertraege" if de else "Contracts"}/{t.replace(" ", "_")}.pdf', rng.choice(['rl', 'fz', 'cr', 'rl2']), 'de' if de else 'en', t, [(heads[0], [line, 3]), (heads[1], [5]), (heads[2], [4]), (heads[3], [term, 3]), (heads[4], [5])])
OFFER = [('Angebot Büromöbel', 'Zehn Schreibtische, höhenverstellbar, zu je 389 Euro.', 'de'), ('Angebot Beleuchtung Lager', 'Austausch von 60 Leuchten gegen LED für 7.300 Euro.', 'de'), ('Angebot Betriebsausflug', 'Schifffahrt mit Mittagessen für 48 Euro je Person.', 'de'), ('Angebot Regalsystem', 'Palettenregal mit 240 Stellplätzen für 16.900 Euro.', 'de'),
         ('Angebot Fahrzeugbeschriftung', 'Beschriftung von drei Transportern für 1.140 Euro.', 'de'), ('Angebot Druck Katalog', 'Druck von 5.000 Katalogen, 132 Seiten.', 'de'), ('Quote carpet showroom', 'Carpet tiles for 260 square metres at 24 pounds each.', 'en'), ('Quote security cameras', 'Eight cameras with recorder for 3,900 pounds.', 'en'), ('Quote catering summer party', 'Buffet for 45 guests at 31 pounds a head.', 'en'), ('Quote website photos', 'Two days of product photos for 1,750 pounds.', 'en'), ('Quote packaging boxes', '10,000 folding boxes, printed in one colour.', 'en')]
for t, line, lang in OFFER:
    add(f'{"Angebote" if lang == "de" else "Quotes"}/{t.replace(" ", "_")}.pdf', rng.choice(['rl', 'fz', 'cr']), lang, t, [('Unser Angebot' if lang == 'de' else 'Our offer', [line, 2]), ('Bedingungen' if lang == 'de' else 'Terms', [3])])
TOPIC_DE = ['Einkauf', 'Vertrieb', 'Lager', 'Marketing', 'Personal', 'IT', 'Arbeitsschutz']
TOPIC_EN = ['Purchasing', 'Sales', 'Showroom', 'Logistics', 'Safety', 'Website', 'Dealers']
SAID_DE = ['Der Kopierer im ersten Stock wird versetzt.', 'Die Heizung im Besprechungsraum wird nachts abgesenkt.', 'Für die Messe werden neue Rollbanner bestellt.', 'Der Gabelstapler wird montags geladen.', 'Die Kündigung eines Kunden wurde besprochen.', 'Die Lieferzeiten bei Zangen haben sich verkürzt.', 'Ein Hotel für die Tagung wird gesucht.']
SAID_EN = ['The label printer moves to the back office.', 'Prices for hinges stay as they are.', 'The van needs new tyres.', 'The website gets a page for dealers.', 'A customer sent back a box of handles.', 'The lift was out of order for a day.', 'Two complaints about late parcels were answered.']
for i in range(14):
    de = i < 7
    t = (TOPIC_DE if de else TOPIC_EN)[i % 7]
    add(f'{"Protokolle/Protokoll" if de else "Minutes/Minutes"}_{t}_{2025 + i % 2}-{rng.randint(1, 9):02d}.docx', 'docx', 'de' if de else 'en', f'{"Protokoll Runde" if de else "Minutes of the round"} {t}', [('Anwesend' if de else 'Present', [f'{person()}, {person()}, {person()}']), ('Stand' if de else 'State of things', [3, (SAID_DE if de else SAID_EN)[i % 7]]), ('Aufgaben' if de else 'Tasks', [2])])
LETTER = [('Mahnung Holzhof Ritter', 'Wir bitten um Ausgleich des offenen Betrags von 612 Euro.', 'de'), ('Anschreiben neue Händler', 'Wir freuen uns auf die Zusammenarbeit im neuen Jahr.', 'de'), ('Beschwerde Spedition', 'Drei Paletten kamen beschädigt an.', 'de'), ('Einladung Jubiläum', 'Wir feiern am 12. September unser fünfzigjähriges Bestehen.', 'de'), ('Zeugnis Auszubildender', 'Die Aufgaben wurden stets sorgfältig erledigt.', 'de'),
          ('Letter to dealers', 'Our counter is closed on 28 August.', 'en'), ('Reference for a former colleague', 'We were always pleased with the work.', 'en'), ('Welcome letter', 'Your first day starts at 9 am at the front desk.', 'en'), ('Onboarding guide', 'Key cards are handed out at reception between 8 and 9.', 'en'), ('Sponsoring request', 'We gladly support the youth team with 300 pounds.', 'en')]
for t, line, lang in LETTER:
    add(f'{"Schriftverkehr" if lang == "de" else "Letters"}/{t.replace(" ", "_")}.docx', 'docx', lang, t, [('', [line, 3])])
MAIL = [('Rückfrage zur Lieferung', 'die Palette mit den Türgriffen fehlt noch. Können Sie nachsehen?', 'de'), ('Termin am Donnerstag', 'passt Ihnen 10 Uhr bei uns im Haus?', 'de'), ('Heizung im Lager', 'der Heizlüfter im Lager ist wieder repariert.', 'de'), ('Neue Preisliste Scharniere', 'anbei die Preise für Scharniere, gültig ab Mai.', 'de'), ('Schlüssel', 'der Schlüssel für den Hof liegt am Empfang.', 'de'), ('Rechnung unklar', 'auf der letzten Rechnung stehen zwei Positionen doppelt.', 'de'), ('Messe Köln', 'unser Stand hat die Nummer 4.2 B 17.', 'de'), ('Urlaubsvertretung', 'im August vertritt mich Jonas Keller.', 'de'), ('Parkausweis', 'der neue Parkausweis ist bis Dezember gültig.', 'de'), ('Danke', 'vielen Dank für die schnelle Hilfe.', 'de'), ('Muster Griffe', 'die Muster gehen morgen in die Post.', 'de'), ('Druckfreigabe Katalog', 'bitte geben Sie die Seiten 4 bis 60 frei.', 'de'), ('Reklamation Bohrer', 'fünf Bohrer sind beim ersten Einsatz gebrochen.', 'de'),
        ('Parcel lost', 'the parcel with the brass hinges never arrived.', 'en'), ('Meeting notes', 'thanks for the good talk yesterday.', 'en'), ('Car park closed', 'the car park at Cooper Wharf is closed on Sunday.', 'en'), ('Question about sizes', 'do you also have the handle in 160 mm?', 'en'), ('Order 88213', 'please add two boxes of wood screws to the order.', 'en'), ('Photos for the website', 'the pictures of the showroom are ready.', 'en'), ('Lunch on Friday', 'shall we go to the place by the harbour?', 'en'), ('Late delivery', 'the truck is stuck and comes two days later.', 'en'), ('New colleague', 'Ruth Holt starts on Monday at the counter.', 'en'), ('Price of pliers', 'could you make us a better price for 200 pliers?', 'en'), ('Broken window', 'the glazier comes on Wednesday morning.', 'en'), ('Training dates', 'the forklift training takes place on 7 and 8 October.', 'en'), ('Thank you', 'the samples arrived safely.', 'en')]
for i, (t, line, lang) in enumerate(MAIL):
    who = person()
    day = datetime.datetime(2026, rng.randint(1, 9), rng.randint(1, 28), rng.randint(7, 18), rng.randint(0, 59))
    add(f'Mails/{day:%Y-%m-%d}_{t.replace(" ", "_")}.eml', rng.choice(['eml', 'eml', 'html-eml']), lang, t, [('', ['Guten Tag,' if lang == 'de' else 'Hello,', line, 'Viele Grüße' if lang == 'de' else 'Best wishes', who])],
        sender=f'{who} <{who.split()[0].lower()}@{rng.choice(["ritter", "alder", "corvo", "zander"])}.example>', date=day.strftime('%a, %d %b %Y %H:%M:00 +0100'), enc=rng.choice(['quoted-printable', 'base64']))
for i in range(6):
    de = i < 3
    p = f'{"Preislisten/Preisliste" if de else "Price_Lists/Price_List"}_{["Scharniere", "Griffe", "Werkzeug", "Hinges", "Handles", "Tools"][i]}.csv'
    more.append(p)
    with open(at(p), 'w', newline='', encoding='utf-8-sig' if de else 'utf-8') as f:
        w = csv.writer(f, delimiter=';' if de else ',')
        w.writerow(['Artikel', 'Bezeichnung', 'Preis EUR'] if de else ['Article', 'Description', 'Price GBP'])
        for k in range(60):
            w.writerow([f'P{i}{k:03d}', f'{rng.choice(GOODS_DE if de else GOODS_EN)} {rng.randint(3, 60)} mm', money(rng.uniform(.5, 60), de)])
for i in range(8):
    de = i < 4
    p = f'{"Personal/Stundenzettel" if de else "HR/Timesheet"}_{(MONTH_DE if de else MONTH_EN)[i % 4]}_2026.xlsx'
    more.append(p)
    book(p, [('Stunden' if de else 'Hours', [['Name', 'Stunden', 'Überstunden'] if de else ['Name', 'Hours', 'Overtime']] + [[person(), rng.randint(120, 170), rng.randint(0, 14)] for _ in range(12)])])
DECK = [('Schulung Brandschutz', 'de', [('Im Brandfall', ['Ruhe bewahren', 'Feuerwehr rufen', 'Sammelplatz im Hof']), ('Feuerlöscher', ['An jeder Treppe', 'Alle zwei Jahre geprüft'])]), ('Produktneuheiten Frühjahr', 'de', [('Griffe', ['Neue Farben', 'Lieferbar ab April']), ('Scharniere', ['Leiser Einzug'])]), ('Lagerumbau', 'de', [('Ziel', ['Mehr Platz für Palettenware']), ('Ablauf', ['Erst Halle Nord, dann Halle Süd'])]),
        ('Safety at work', 'en', [('Lifting', ['Bend your knees', 'Ask for help above 25 kg']), ('Ladders', ['Check them before use'])]), ('Dealer day', 'en', [('Programme', ['Welcome at 10', 'Tour of the showroom', 'Lunch']), ('Offers', ['Ten percent off hinges'])]), ('Website relaunch', 'en', [('Why', ['Old pages load slowly']), ('Plan', ['Texts by March', 'Launch in April'])])]
for t, lang, parts in DECK:
    add(f'{"Praesentationen" if lang == "de" else "Slides"}/{t.replace(" ", "_")}.pptx', 'pptx', lang, t, parts)
NOTE = [('Notizen/Ideen_Katalog.md', 'md', 'de', 'Ideen für den Katalog', [('Bilder', ['Mehr Fotos aus Werkstätten.']), ('Texte', ['Kürzer und mit Maßen.'])]), ('Notizen/Einkaufsliste.txt', 'txt', 'de', 'Einkaufsliste Küche', [('', ['Kaffee, Tee, Spülmittel, Servietten'])]), ('Notizen/Telefonat_Spedition.md', 'md', 'de', 'Telefonat mit der Spedition', [('Ergebnis', ['Abholung künftig dienstags und freitags.'])]), ('Wiki/Hausordnung.html', 'html', 'de', 'Hausordnung', [('Ruhezeiten', ['Zwischen 13 und 14 Uhr bitte nicht bohren.']), ('Müll', ['Papier in die blaue Tonne.'])]),
        ('Wiki/Opening_Hours.html', 'html', 'en', 'Opening hours', [('Counter', ['Monday to Friday from 8 to 17.'])]), ('Wiki/Phone_Greeting.md', 'md', 'en', 'How we answer the phone', [('Greeting', ['Say the name of the firm and your own.'])]), ('Notes/printer_paper.txt', 'txt', 'en', 'Printer paper', [('', ['New paper is in the cupboard next to the printer.'])]), ('Notes/lift_code.txt', 'txt', 'en', 'Goods lift', [('', ['Hold the button until the door has closed.'])])]
for p, k, lang, t, parts in NOTE:
    add(p, k, lang, t, parts)
SCANS = [('Scans/Lieferschein_unterschrieben.pdf', ['Lieferschein 5521', 'Empfangen: 12 Kartons', 'Unterschrift unleserlich']), ('Scans/Alte_Baugenehmigung.pdf', ['Bauaufsichtsamt', 'Genehmigung Az. 114/78']), ('Scans/Signed_Receipt.pdf', ['Receipt', 'Received with thanks']), ('Scans/Quittung_Taxi.pdf', ['Taxi Quittung', '18,40 Euro'])]
for p, lines in SCANS:
    more.append(p)
    scan(p, lines)

# What must never be read: keys, and what the folder's own .gitignore leaves out.
at('.env').write_text('API_KEY=not-a-real-key-heating-landlord-480\n', encoding='utf-8')
at('.gitignore').write_text('Privat/\n*.bak.txt\n', encoding='utf-8')
at('Privat/Tagebuch.txt').write_text('Privat: Die Heizung im Büro an der Lindenallee ist zu laut.\n', encoding='utf-8')
at('Notizen/alt.bak.txt').write_text('Alte Fassung: Heizung, Vermieter, Lindenallee.\n', encoding='utf-8')
at('credentials.txt').write_text('landlord portal: user talbach, password not-a-real-one\n', encoding='utf-8')

if chromium:
    (OUT / 'chromium.json').write_text(json.dumps(chromium), encoding='utf-8')
    root = Path(__file__).resolve().parents[3]
    exe = root / 'node_modules/electron/dist/electron.exe'
    subprocess.run([str(exe), str(Path(__file__).with_name('print.cjs')), str(OUT / 'chromium.json')], check=True, timeout=300)
    (OUT / 'chromium.json').unlink()
    shutil.rmtree(OUT / 'chromium.json.profile', ignore_errors=True)

# ───────────── the questions with their places ─────────────

def place(path, words):
    f, ext = DOCS / path, path.rsplit('.', 1)[-1]
    flat = lambda s: ' '.join(s.replace('\xad', '').split())
    if ext == 'pdf':
        doc = fitz.open(f)
        pages = [i + 1 for i, p in enumerate(doc) if flat(words) in flat(p.get_text())]
        if not pages:  # cut by the end of a line in a table, or by a hyphen
            pages = [i + 1 for i, p in enumerate(doc) if p.search_for(words)]
        assert len(pages) == 1, (path, words, pages)
        return dict(page=pages[0], of=len(doc))
    d = next(x for x in keys if x.path == path)
    if ext == 'docx':
        hit = [h for h, ps in d.parts if any(isinstance(p, str) and words in p for p in ps)]
        assert len(hit) == 1, (path, words)
        return dict(heading=hit[0])
    if ext == 'pptx':
        return dict(slide=next(i for i, (h, ps) in enumerate(d.parts, 2) if any(words in p for p in ps)))
    if ext == 'xlsx':
        from openpyxl import load_workbook
        for ws in load_workbook(f).worksheets:
            for r in ws.iter_rows():
                if any(words in str(c.value) for c in r):
                    return dict(sheet=ws.title, row=r[0].row)
        raise AssertionError((path, words))
    if ext == 'eml':
        return dict(attachment=d.meta['attachment'], page=1) if d.kind == 'att-eml' else dict(mail=True)
    hit = next(h for h, ps in d.parts if any(isinstance(p, str) and words in p for p in ps))
    return dict(heading=hit) if hit else dict(whole=True)


qs = [dict(q=q, lang=l, file=f, words=w, **place(f, w)) for q, l, f, w in FOUND] + [dict(q=q, lang=l, absent=True) for q, l in ABSENT]
files = [d.path for d in keys] + more
assert len(files) == 200 and len(set(files)) == 200, (len(files), len(set(files)))
assert len(qs) == 60
(OUT / 'questions.json').write_text(json.dumps(dict(documents=len(files), scans=[p for p, _ in SCANS], questions=qs), ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
pages = sum(len(fitz.open(DOCS / f)) for f in files if f.endswith('.pdf'))
print(f'{len(files)} documents, {sum(f.endswith(".pdf") for f in files)} PDFs with {pages} pages, {sum((DOCS / f).stat().st_size for f in files) / 1e6:.1f} MB; {len(qs)} questions')
