# The invented documents that hold the answers, and the 60 questions. Written before anything was built that reads
# them. Every name, firm, number and address here is made up.
#
# D(path, kind, title, sections): a section is (heading, [paragraphs]); a number in the list stands for that many
# clauses of the usual small print (small.py), so that the answer sits somewhere in the middle of a real length.
from dataclasses import dataclass, field


@dataclass
class D:
    path: str
    kind: str  # how it is made: rl (reportlab), rl2 (two columns), fz (PyMuPDF), cr (Chromium), docx, xlsx, pptx, eml, ...
    lang: str
    title: str
    parts: list
    meta: dict = field(default_factory=dict)


PDF = [
    D('Vertraege/Mietvertrag_Buero_Lindenallee.pdf', 'rl', 'de', 'Mietvertrag über Büroräume Lindenallee 14', [
        ('Mietgegenstand', ['Der Vermieter Grundwerk Immobilien KG vermietet dem Mieter Talbach & Söhne GmbH die im zweiten Obergeschoss gelegenen Büroräume in der Lindenallee 14 mit einer Fläche von 412 Quadratmetern.', 3]),
        ('Miete und Nebenkosten', ['Die monatliche Miete beträgt 5.150 Euro zuzüglich Umsatzsteuer und ist bis zum dritten Werktag eines Monats zu zahlen.', 4]),
        ('Heizung und Warmwasser', ['Die Heizungsanlage wird vom Vermieter einmal jährlich gewartet; die Kosten der Wartung trägt der Mieter bis höchstens 480 Euro im Jahr. In der Zeit vom 1. Oktober bis zum 30. April ist eine Raumtemperatur von mindestens 20 Grad zu gewährleisten.', 3]),
        ('Bauliche Veränderungen', [5]),
        ('Laufzeit und Kündigung', ['Das Mietverhältnis kann von beiden Seiten mit einer Frist von neun Monaten zum Ende eines Kalenderjahres gekündigt werden. Die Kündigung bedarf der Schriftform.', 4]),
        ('Schlussbestimmungen', [5])]),
    D('Vertraege/Mietvertrag_Lager_Hafenstrasse.pdf', 'fz', 'de', 'Mietvertrag Lagerhalle Hafenstraße 3', [
        ('Mietgegenstand', ['Vermietet wird die Lagerhalle Hafenstraße 3 mit 1.900 Quadratmetern Grundfläche und zwei Rolltoren.', 4]),
        ('Nutzung', [4, 'Die zulässige Tragfähigkeit des Hallenbodens beträgt 2.500 Kilogramm je Quadratmeter. Regale sind im Boden zu verankern.', 2]),
        ('Beheizung', ['Eine Beheizung der Lagerflächen ist nicht geschuldet. Der Mieter schützt Wasserleitungen selbst vor Frost.', 3]),
        ('Kündigung', ['Eine ordentliche Kündigung ist erstmals nach fünf Jahren mit einer Frist von zwölf Monaten möglich.', 5])]),
    D('Contracts/Lease_Bristol_Showroom.pdf', 'cr', 'en', 'Lease of the showroom at 8 Cooper Wharf, Bristol', [
        ('Premises', ['The landlord lets to the tenant the ground floor showroom at 8 Cooper Wharf, Bristol, measuring 260 square metres.', 4]),
        ('Rent', ['The yearly rent is 54,000 pounds, payable in four equal parts.', 4]),
        ('Repairs and heating', ['The landlord keeps the boiler in working order; the tenant pays for the gas used.', 3]),
        ('Dealings with the premises', [3, 'The tenant may sublet up to 40 square metres to one partner firm, provided the landlord has agreed in writing beforehand. The tenant may not assign the lease as a whole.', 3]),
        ('End of the lease', ['Either side may end the lease on 24 June 2029 by giving six months of notice.', 5])]),
    D('Vertraege/Leasing_Kopierer_Kanter.pdf', 'fz', 'de', 'Leasingvertrag Multifunktionsgerät Kanter K-4500', [
        ('Gegenstand', ['Der Leasinggeber überlässt dem Leasingnehmer zwei Multifunktionsgeräte Kanter K-4500 zur Nutzung.', 3]),
        ('Rate und Seitenvolumen', ['Die monatliche Rate beträgt 189 Euro. Darin sind 12.000 Seiten im Monat enthalten; jede weitere Seite kostet 0,9 Cent.', 3]),
        ('Rückgabe', ['Nach 48 Monaten sind die Geräte in ordnungsgemäßem Zustand zurückzugeben.', 6])]),
    D('Contracts/Framework_Agreement_Brightwell_Paper.pdf', 'rl2', 'en', 'Framework agreement with Brightwell Paper Ltd', [
        ('Scope', ['Brightwell Paper Ltd supplies cartons, tissue and copy paper to the buyer on call.', 5]),
        ('Prices', [3, 'The prices in annex A stay unchanged until 31 March 2027. After that date either side may ask for new talks on prices.', 3]),
        ('Orders and delivery', ['Goods are delivered within five working days after an order was confirmed.', 6]),
        ('General terms', [7])]),
    D('Vertraege/Wartungsvertrag_Aufzug_Hebelin.pdf', 'rl', 'de', 'Vollwartungsvertrag Aufzugsanlage', [
        ('Leistungsumfang', ['Die Hebelin Aufzugstechnik GmbH übernimmt die vollständige Wartung der Personenaufzugsanlage Nr. 77120.', 4]),
        ('Störungen und Personenbefreiung', [2, 'Bei eingeschlossenen Personen trifft ein Monteur innerhalb von 45 Minuten nach Eingang des Notrufs ein, an allen Tagen und rund um die Uhr. Sonstige Störungen werden am nächsten Werktag behoben.', 3]),
        ('Vergütung', ['Die Jahrespauschale beträgt 2.940 Euro netto.', 5])]),
    D('Versicherungen/Betriebshaftpflicht_Police_2026.pdf', 'rl', 'de', 'Versicherungsschein Betriebshaftpflicht', [
        ('Versicherte Risiken', ['Versichert ist die gesetzliche Haftpflicht des Versicherungsnehmers aus dem Betrieb eines Handels mit Beschlägen und Werkzeugen.', 4]),
        ('Versicherungssummen', ['Die Versicherungssumme beträgt 5 Millionen Euro pauschal für Personen- und Sachschäden.', 3, 'Die Selbstbeteiligung des Versicherungsnehmers beträgt 1.500 Euro je Schadenfall.', 2]),
        ('Ausschlüsse', [6])]),
    D('Insurance/Goods_in_Transit_Policy.pdf', 'cr', 'en', 'Goods in transit policy schedule', [
        ('What is covered', ['The insurer covers loss of or damage to goods while they are carried by road within Great Britain, up to 60,000 pounds per load.', 5]),
        ('What is not covered', [3, 'There is no cover for goods left in an unattended vehicle between 9 pm and 6 am, unless the vehicle stands in a locked building or a guarded yard.', 3]),
        ('Claims', ['Claims have to be reported within seven days.', 5])]),
    D('Contracts/Service_Agreement_Cloudharbor_Hosting.pdf', 'rl2', 'en', 'Hosting service agreement with Cloudharbor', [
        ('Services', ['Cloudharbor runs the web shop and the merchandise system of the customer on its servers.', 5]),
        ('Service levels', [4, 'Cloudharbor promises an availability of 99.7 percent in each calendar month. For every full hour below that level the customer receives a credit of 5 percent of the monthly fee, at most half of it.', 3]),
        ('Data protection', [6]),
        ('Term', ['The agreement runs for 24 months and renews for twelve months at a time.', 4])]),
    D('Angebote/Angebot_Gabelstapler_Rothmann.pdf', 'fz', 'de', 'Angebot Elektro-Gabelstapler RX 20', [
        ('Angebotene Ware', ['Wir bieten Ihnen einen Elektro-Gabelstapler RX 20 mit 1.800 Kilogramm Hubkraft zum Preis von 31.400 Euro netto an.', 3]),
        ('Lieferung', ['Die Lieferzeit beträgt 14 Wochen ab Auftragsbestätigung. Die Einweisung von bis zu vier Fahrern ist im Preis enthalten.', 3]),
        ('Bedingungen', [5])]),
    D('Vertraege/Stromliefervertrag_2026.pdf', 'rl', 'de', 'Stromliefervertrag Gewerbe', [
        ('Lieferumfang', ['Die Stadtwerke Muldetal liefern den gesamten Bedarf an elektrischer Energie für die Abnahmestelle Lindenallee 14.', 4]),
        ('Preise', [2, 'Der Arbeitspreis beträgt 27,4 Cent je Kilowattstunde, der Grundpreis 18,90 Euro im Monat.', 3]),
        ('Laufzeit', ['Der Vertrag endet am 31. Dezember 2027.', 4])]),
    D('Gutachten/Brandschutzgutachten_Lindenallee.pdf', 'rl', 'de', 'Brandschutztechnische Stellungnahme', [
        ('Anlass und Umfang', ['Das Ingenieurbüro Feldhaus wurde beauftragt, den vorbeugenden Brandschutz im Gebäude zu beurteilen.', 6]),
        ('Baulicher Brandschutz', [8]),
        ('Rettungswege', [4, 'Die Fluchttür im Untergeschoss öffnet entgegen der Fluchtrichtung. Dieser Mangel ist bis zum 15. Mai 2026 zu beseitigen.', 5]),
        ('Anlagentechnischer Brandschutz', ['Die Rauchmelder entsprechen dem Stand der Technik.', 7])]),
    D('Reports/Annual_Report_2025.pdf', 'cr', 'en', 'Annual report 2025', [
        ('Letter to the shareholders', [8]),
        ('Markets', [5, 'Revenue in the Nordic countries grew by 18 percent to 2.3 million euros, driven by two new dealers in Norway and Sweden.', 5]),
        ('People', ['At the end of the year 64 people worked for the group.', 7]),
        ('Risks', [8]),
        ('Outlook', ['We expect sales to grow in the single digits.', 6])]),
    D('Finanzen/Jahresabschluss_2025.pdf', 'rl', 'de', 'Jahresabschluss zum 31. Dezember 2025', [
        ('Allgemeine Angaben', [6]),
        ('Bilanzierung und Bewertung', [7]),
        ('Erläuterungen zur Bilanz', [3, 'Die Rückstellungen für Gewährleistungen betragen 64.000 Euro (Vorjahr 51.000 Euro) und decken die erwarteten Ansprüche der Kunden aus den letzten zwei Jahren ab.', 4]),
        ('Sonstige Angaben', ['Im Durchschnitt waren 61 Arbeitnehmer beschäftigt.', 6])]),
    D('Handbuecher/Handbuch_Hydraulikpresse_HX200.pdf', 'fz', 'de', 'Betriebsanleitung Hydraulikpresse HX 200', [
        ('Sicherheit', [8]),
        ('Bedienung', [9]),
        ('Wartung und Pflege', [4, 'Das Hydrauliköl ist alle 2.000 Betriebsstunden, spätestens jedoch nach zwei Jahren zu wechseln. Zu verwenden ist Öl der Klasse HLP 46.', 5]),
        ('Störungen', [7])]),
    D('Manuals/Label_Printer_ZT410_Manual.pdf', 'rl', 'en', 'Label printer LP 410 user manual', [
        ('Getting started', [7]),
        ('Loading labels', [6]),
        ('Error messages', ['Error E12: the print head is open. Close it until it clicks.', 'Error E17: the ribbon sensor is dirty. Clean it with a dry cotton swab and switch the printer off and on again.', 'Error E21: the labels ran out.', 4]),
        ('Care', [6])]),
    D('Gutachten/Pruefbericht_Trinkwasser_2026.pdf', 'fz', 'de', 'Prüfbericht Trinkwasseruntersuchung', [
        ('Probenahme', ['Die Proben wurden am 3. Februar 2026 an vier Entnahmestellen gezogen.', 3]),
        ('Ergebnisse', ['Legionella species: 80 KBE je 100 ml an der Entnahmestelle Dusche Erdgeschoss; der technische Maßnahmenwert von 100 KBE wird nicht überschritten.', 3]),
        ('Bewertung', [4])]),
    D('Contracts/NDA_Halvorsen_Tools.pdf', 'rl', 'en', 'Mutual non-disclosure agreement with Halvorsen Tools AS', [
        ('Purpose', ['The parties wish to talk about a joint range of hand tools.', 4]),
        ('Duties', [6, 'The duties of confidentiality survive for five years after this agreement has ended, for whatever reason it ended.', 3]),
        ('General', [5])]),
    D('Rechnungen/Rechnung_2026-0417_Malerbetrieb_Krug.pdf', 'inv', 'de', 'Rechnung 2026-0417', [], dict(
        seller='Malerbetrieb Krug', no='2026-0417', date='22. April 2026',
        rows=[('Treppenhaus streichen, zwei Anstriche', '1', '2.950,00'), ('Geländer lackieren', '1', '300,00')], net='3.250,00', vat='617,50', total='3.867,50')),
    D('Invoices/Invoice_HB-5521_Harbour_Movers.pdf', 'inv', 'en', 'Invoice HB-5521', [], dict(
        seller='Harbour Movers Ltd', no='HB-5521', date='9 May 2026',
        rows=[('Removal of office furniture, two vans', '1', '1,240.00'), ('Waiting time at the loading bay, 3 hours', '3', '135.00')], net='1,375.00', vat='275.00', total='1,650.00')),
    D('Vertraege/Gesellschaftsvertrag_Talbach.pdf', 'rl', 'de', 'Gesellschaftsvertrag der Talbach & Söhne GmbH', [
        ('Firma und Sitz', [4]),
        ('Geschäftsführung', [6]),
        ('Verfügung über Geschäftsanteile', [2, 'Die Abtretung von Geschäftsanteilen bedarf der Zustimmung der Gesellschafterversammlung mit einer Mehrheit von 75 Prozent der abgegebenen Stimmen. Den übrigen Gesellschaftern steht ein Vorkaufsrecht zu.', 4]),
        ('Gewinnverwendung', [6])]),
    D('Vertraege/Bauvertrag_Dachsanierung_Wenzel.pdf', 'rl', 'de', 'Bauvertrag Dachsanierung Lagerhalle', [
        ('Leistung', ['Die Dachdeckerei Wenzel erneuert die Abdichtung und die Lichtkuppeln der Lagerhalle.', 5]),
        ('Fristen', ['Die Arbeiten beginnen am 4. Mai 2026 und sind bis zum 26. Juni 2026 abzuschließen.', 3, 'Gerät der Auftragnehmer in Verzug, zahlt er eine Vertragsstrafe von 0,2 Prozent der Auftragssumme je Werktag, höchstens jedoch 5 Prozent.', 3]),
        ('Vergütung', ['Die Auftragssumme beträgt 148.000 Euro netto.', 6])]),
    D('Finance/Loan_Agreement_Northbank.pdf', 'cr', 'en', 'Loan agreement with Northbank', [
        ('The loan', ['Northbank lends the borrower 350,000 euros at a fixed rate of 4.1 percent a year.', 5]),
        ('Repayment', ['The loan is repaid in 60 equal monthly instalments.', 4, 'The borrower may repay the loan early at the end of any quarter against a fee of one percent of the amount still outstanding.', 3]),
        ('Security', [7])]),
]

DOCX = [
    D('Personal/Arbeitsvertrag_Lindqvist.docx', 'docx', 'de', 'Arbeitsvertrag Mara Lindqvist', [
        ('Tätigkeit', ['Mara Lindqvist wird ab dem 1. März 2025 als Sachbearbeitung Einkauf eingestellt.', 3]),
        ('Vergütung', ['Das Bruttogehalt beträgt 3.720 Euro im Monat.', 3]),
        ('Urlaub', ['Der jährliche Erholungsurlaub beträgt 28 Arbeitstage bei einer Fünftagewoche.', 2]),
        ('Beendigung', [4])]),
    D('HR/Employment_Contract_Okafor.docx', 'docx', 'en', 'Employment contract Ike Okafor', [
        ('Position', ['Ike Okafor joins the company as a sales engineer in Bristol on 2 June 2025.', 3]),
        ('Working time and place', ['The weekly working time is 37.5 hours. Remote work is possible on up to two days a week once the probation period is over.', 3]),
        ('Pay', ['The yearly salary is 46,500 pounds.', 3]),
        ('Ending the employment', [4])]),
    D('Protokolle/Protokoll_Gesellschafterversammlung_2026-03.docx', 'docx', 'de', 'Protokoll der Gesellschafterversammlung vom 19. März 2026', [
        ('Anwesenheit', [2]),
        ('Feststellung des Jahresabschlusses', ['Der Jahresabschluss 2025 wird einstimmig festgestellt.', 2]),
        ('Ergebnisverwendung', ['Vom Jahresüberschuss werden 120.000 Euro an die Gesellschafter ausgeschüttet, der Rest wird auf neue Rechnung vorgetragen.', 2]),
        ('Verschiedenes', [3])]),
    D('Minutes/Board_Minutes_2026-06.docx', 'docx', 'en', 'Minutes of the board meeting, 11 June 2026', [
        ('Attendance', [2]),
        ('Finances', [3]),
        ('Merchandise system', ['The board put off the switch to the new merchandise system until January 2027, because the stock data is not clean yet.', 2]),
        ('Any other business', [3])]),
    D('Richtlinien/Reiserichtlinie_2026.docx', 'docx', 'de', 'Reiserichtlinie', [
        ('Geltungsbereich', [2]),
        ('Bahn und Flug', ['Bahnfahrten werden in der zweiten Klasse gebucht, ab vier Stunden Fahrt in der ersten.', 2]),
        ('Übernachtung', ['Übernachtungskosten werden bis 140 Euro je Nacht einschließlich Frühstück erstattet, in Großstädten bis 170 Euro.', 2]),
        ('Abrechnung', ['Belege sind innerhalb von 30 Tagen einzureichen.', 3])]),
    D('Angebote/Angebot_Webseite_Pixelhof.docx', 'docx', 'de', 'Angebot neue Webseite', [
        ('Ausgangslage', [3]),
        ('Leistungen', ['Wir gestalten zwölf Seitentypen und setzen sie technisch um. Im Festpreis enthalten sind zwei Korrekturschleifen je Entwurf.', 3]),
        ('Preis', ['Der Festpreis beträgt 18.600 Euro netto.', 3])]),
    D('Proposals/Warehouse_Automation_Proposal.docx', 'docx', 'en', 'Proposal for automating the warehouse', [
        ('Where we stand', [3]),
        ('What we propose', ['Six shuttle robots bring the shelves to two picking stations.', 3]),
        ('What it costs and what it brings', ['The investment of 410,000 euros pays for itself after 3.4 years, mostly through fewer picking errors and shorter ways.', 2]),
        ('Next steps', [3])]),
    D('Schriftverkehr/Kuendigung_Telefonvertrag_Fernklang.docx', 'docx', 'de', 'Kündigung unseres Telefonvertrags', [
        ('Kündigung', ['Hiermit kündigen wir den Telefonvertrag mit der Kundennummer 88-20417 fristgerecht zum 30. November 2026. Bitte bestätigen Sie uns den Eingang dieses Schreibens.', 2])]),
    D('Datenschutz/Verzeichnis_Verarbeitungstaetigkeiten.docx', 'docx', 'de', 'Verzeichnis der Verarbeitungstätigkeiten', [
        ('Kundenverwaltung', [3]),
        ('Lohnabrechnung', ['Lohnunterlagen werden zehn Jahre aufbewahrt.', 2]),
        ('Bewerbungen', ['Unterlagen abgelehnter Bewerberinnen und Bewerber werden sechs Monate nach der Absage gelöscht.', 2]),
        ('Videoüberwachung', ['Aufnahmen des Lagertors werden nach 72 Stunden überschrieben.', 2])]),
]

# Sheets are made in make.py: (sheet, header, rows as made there); here only the line that holds the answer.
XLSX = [
    D('Finanzen/Budget_2026.xlsx', 'budget', 'de', 'Budget 2026', []),
    D('Warehouse/Inventory_Bristol.xlsx', 'stock', 'en', 'Inventory Bristol', []),
    D('Vertrieb/Umsatz_nach_Kunden_2025.xlsx', 'revenue', 'de', 'Umsatz nach Kunden', []),
    D('Operations/Vehicle_Fleet.xlsx', 'fleet', 'en', 'Vehicle fleet', []),
    D('Personal/Schichtplan_Juni_2026.xlsx', 'shifts', 'de', 'Schichtplan', []),
    D('Projects/Project_Timeline.xlsx', 'timeline', 'en', 'Project timeline', []),
]

PPTX = [
    D('Strategie/Strategie_2027.pptx', 'pptx', 'de', 'Strategie 2027', [
        ('Wo wir stehen', ['Umsatz stabil', 'Marge leicht unter Plan', 'Neukunden vor allem im Netz']),
        ('Drei Schwerpunkte', ['Eigenmarke ausbauen', 'Lieferzeiten halbieren', 'Näher an die Kunden im Süden']),
        ('Neue Standorte', ['Eröffnung einer Filiale in Graz im Herbst 2027', 'Mietfläche etwa 300 Quadratmeter', 'Vier neue Stellen']),
        ('Zahlen', ['Investition 420.000 Euro', 'Gewinnschwelle nach 30 Monaten'])]),
    D('Sales/Sales_Kickoff_2026.pptx', 'pptx', 'en', 'Sales kick-off 2026', [
        ('Last year', ['Orders up 6 percent', 'Two dealers lost']),
        ('Our targets', ['Every dealer visited twice', 'Quotes answered within a day']),
        ('How we are paid', ['Commission of 3 percent on all orders', 'Commission rises to 4 percent once yearly orders pass 250,000 euros']),
        ('Dates', ['Trade fair in Cologne, 1 to 4 March'])]),
    D('Marketing/Customer_Survey_2026.pptx', 'pptx', 'en', 'Customer survey 2026', [
        ('Who answered', ['412 customers', 'Half of them craft businesses']),
        ('What they like', ['Friendly staff', 'Wide range of fittings']),
        ('What bothers them', ['Most frequent complaint: missing delivery notes', 'Second: long waits on the phone']),
        ('What we do next', ['Delivery notes by mail from May'])]),
]

EML = [
    D('Mails/2026-02-11_Hausverwaltung_Stellplaetze.eml', 'eml', 'de', 'Stellplätze im Hof', [
        ('', ['Guten Tag,', 'die Stellplätze 7 bis 9 im Hof werden wegen der Kanalarbeiten vom 2. bis 20. März gesperrt. Als Ersatz können Sie in dieser Zeit die Plätze an der Rückseite des Hauses nutzen.', 'Freundliche Grüße', 'Grundwerk Immobilien KG'])],
        dict(sender='Hausverwaltung Grundwerk <verwaltung@grundwerk.example>', date='Wed, 11 Feb 2026 09:12:00 +0100', enc='quoted-printable')),
    D('Mails/2026-07-03_Halvorsen_new_prices.eml', 'eml', 'en', 'New price list from September', [
        ('', ['Dear all,', 'steel has become dearer again. From 1 September we have to raise the prices of our pliers and wrenches by 6 percent. Orders placed before that date are still delivered at the old price.', 'Kind regards', 'Signe Halvorsen'])],
        dict(sender='Signe Halvorsen <signe@halvorsen-tools.example>', date='Fri, 3 Jul 2026 14:40:00 +0200', enc='base64')),
    D('Mails/2026-07-28_Steuerkanzlei_Lohnunterlagen.eml', 'html-eml', 'de', 'Lohnunterlagen Juli', [
        ('', ['Sehr geehrte Damen und Herren,', 'für die Lohnabrechnung Juli benötigen wir von Ihnen bis zum 12. August die Stundenzettel und die Krankmeldungen. Später eingehende Unterlagen berücksichtigen wir erst im September.', 'Mit freundlichen Grüßen', 'Steuerkanzlei Abendroth'])],
        dict(sender='Steuerkanzlei Abendroth <lohn@abendroth.example>', date='Tue, 28 Jul 2026 08:05:00 +0200')),
    D('Mails/2026-05-19_Voltara_safety_notice.eml', 'eml', 'en', 'Important safety notice: chargers', [
        ('', ['Dear customer,', 'chargers of batch 7741 can overheat. Please stop selling them at once and send them back to us at our cost. All other batches are safe.', 'Voltara Quality Team'])],
        dict(sender='Voltara Quality <quality@voltara.example>', date='Tue, 19 May 2026 16:22:00 +0100', enc='quoted-printable')),
    D('Mails/2026-06-02_Kaeltetechnik_Angebot.eml', 'att-eml', 'de', 'Unser Angebot für Ihr Büro', [
        ('', ['Guten Tag,', 'wie besprochen erhalten Sie anbei unser Angebot. Bei Fragen rufen Sie gern an.', 'Kältetechnik Marlow'])],
        dict(sender='Kältetechnik Marlow <info@marlow.example>', date='Tue, 2 Jun 2026 11:30:00 +0200', attachment='Angebot_Klimaanlage.pdf',
             body=[('Angebot Klimaanlage', [2, 'Wir liefern und montieren eine Split-Klimaanlage mit drei Innengeräten zum Festpreis von 9.850 Euro netto.', 3])])),
]

OTHER = [
    D('Notizen/Telefonat_Zoll.md', 'md', 'de', 'Telefonat mit dem Zoll', [
        ('Ergebnis', ['Für unsere Möbelbeschläge gilt die Zolltarifnummer 8302 42 00.', 'Der Zollsatz bei der Einfuhr aus der Türkei ist null.']),
        ('Offen', ['Ursprungszeugnis beim Lieferanten anfordern.'])]),
    D('Wiki/Returns_Policy.html', 'html', 'en', 'Returns policy', [
        ('Within 30 days', ['Customers get the full price back when the goods are unused.']),
        ('After 30 days', ['We take goods back for up to 90 days, less a restocking fee of 15 percent of the price.']),
        ('Never', ['Goods cut to size are not taken back.'])]),
    D('Notes/server_room.txt', 'txt', 'en', 'Server room', [
        ('', ['The door code changes every quarter.', 'The spare key to the server room is kept by Priya Raman in the front office, in the grey cabinet.', 'Never prop the door open.'])]),
]

# (the question, its language, the document, exact words that stand at the right place)
FOUND = [
    ('What did we agree with the landlord of the office about the heating?', 'en', 'Vertraege/Mietvertrag_Buero_Lindenallee.pdf', 'bis höchstens 480 Euro im Jahr'),
    ('Mit welcher Frist können wir das Büro in der Lindenallee kündigen?', 'de', 'Vertraege/Mietvertrag_Buero_Lindenallee.pdf', 'mit einer Frist von neun Monaten'),
    ('Wie viel Gewicht hält der Boden im Lager Hafenstraße aus?', 'de', 'Vertraege/Mietvertrag_Lager_Hafenstrasse.pdf', '2.500 Kilogramm je Quadratmeter'),
    ('Dürfen wir einen Teil des Showrooms in Bristol untervermieten?', 'de', 'Contracts/Lease_Bristol_Showroom.pdf', 'may sublet up to 40 square metres'),
    ('Wie viele Kopien im Monat sind beim Leasing der Kopierer dabei?', 'de', 'Vertraege/Leasing_Kopierer_Kanter.pdf', '12.000 Seiten im Monat'),
    ('Until when are the prices of Brightwell fixed?', 'en', 'Contracts/Framework_Agreement_Brightwell_Paper.pdf', 'stay unchanged until 31 March 2027'),
    ('How quickly does the lift company have to come when somebody is stuck?', 'en', 'Vertraege/Wartungsvertrag_Aufzug_Hebelin.pdf', 'innerhalb von 45 Minuten'),
    ('Wie hoch ist unser Eigenanteil, wenn die Betriebshaftpflicht zahlt?', 'de', 'Versicherungen/Betriebshaftpflicht_Police_2026.pdf', '1.500 Euro je Schadenfall'),
    ('Are goods insured when they stay in the van overnight?', 'en', 'Insurance/Goods_in_Transit_Policy.pdf', 'between 9 pm and 6 am'),
    ('Welche Gutschrift bekommen wir, wenn der Hosting-Anbieter die Verfügbarkeit nicht einhält?', 'de', 'Contracts/Service_Agreement_Cloudharbor_Hosting.pdf', 'credit of 5 percent of the monthly fee'),
    ('Wie lange dauert es, bis der Gabelstapler geliefert wird?', 'de', 'Angebote/Angebot_Gabelstapler_Rothmann.pdf', '14 Wochen ab Auftragsbestätigung'),
    ('What do we pay per kilowatt hour of electricity?', 'en', 'Vertraege/Stromliefervertrag_2026.pdf', '27,4 Cent je Kilowattstunde'),
    ('Welcher Mangel wurde bei der Fluchttür festgestellt?', 'de', 'Gutachten/Brandschutzgutachten_Lindenallee.pdf', 'öffnet entgegen der Fluchtrichtung'),
    ('How did our business in Scandinavia develop?', 'en', 'Reports/Annual_Report_2025.pdf', 'Revenue in the Nordic countries grew by 18 percent'),
    ('Wie viel Geld haben wir für Garantiefälle zurückgestellt?', 'de', 'Finanzen/Jahresabschluss_2025.pdf', 'betragen 64.000 Euro'),
    ('Wann muss das Öl der Hydraulikpresse gewechselt werden?', 'de', 'Handbuecher/Handbuch_Hydraulikpresse_HX200.pdf', 'alle 2.000 Betriebsstunden'),
    ('What does error E17 on the label printer mean?', 'en', 'Manuals/Label_Printer_ZT410_Manual.pdf', 'the ribbon sensor is dirty'),
    ('Was ergab die Wasserprobe auf Legionellen?', 'de', 'Gutachten/Pruefbericht_Trinkwasser_2026.pdf', '80 KBE je 100 ml'),
    ('Wie lange müssen wir nach Vertragsende gegenüber Halvorsen schweigen?', 'de', 'Contracts/NDA_Halvorsen_Tools.pdf', 'survive for five years'),
    ('Was hat der Maler Krug für das Treppenhaus berechnet?', 'de', 'Rechnungen/Rechnung_2026-0417_Malerbetrieb_Krug.pdf', '3.867,50'),
    ('Did the movers charge us for waiting?', 'en', 'Invoices/Invoice_HB-5521_Harbour_Movers.pdf', 'Waiting time at the loading bay'),
    ('What majority is needed before a shareholder can sell their shares?', 'en', 'Vertraege/Gesellschaftsvertrag_Talbach.pdf', '75 Prozent der abgegebenen Stimmen'),
    ('Was passiert, wenn der Dachdecker nicht rechtzeitig fertig wird?', 'de', 'Vertraege/Bauvertrag_Dachsanierung_Wenzel.pdf', '0,2 Prozent der Auftragssumme je Werktag'),
    ('What does it cost to pay back the bank loan early?', 'en', 'Finance/Loan_Agreement_Northbank.pdf', 'against a fee of one percent'),
    ('How many days of holiday does Mara Lindqvist have?', 'en', 'Personal/Arbeitsvertrag_Lindqvist.docx', '28 Arbeitstage'),
    ('Wie viele Tage in der Woche darf Ike Okafor von zu Hause arbeiten?', 'de', 'HR/Employment_Contract_Okafor.docx', 'up to two days a week'),
    ('Wie viel Gewinn wurde im März an die Gesellschafter ausgeschüttet?', 'de', 'Protokolle/Protokoll_Gesellschafterversammlung_2026-03.docx', '120.000 Euro an die Gesellschafter'),
    ('Why did the board postpone the new merchandise system?', 'en', 'Minutes/Board_Minutes_2026-06.docx', 'the stock data is not clean yet'),
    ('Wie teuer darf ein Hotel auf einer Dienstreise sein?', 'de', 'Richtlinien/Reiserichtlinie_2026.docx', '140 Euro je Nacht'),
    ('Wie viele Korrekturrunden sind im Angebot für die Webseite enthalten?', 'de', 'Angebote/Angebot_Webseite_Pixelhof.docx', 'zwei Korrekturschleifen'),
    ('Nach welcher Zeit rechnet sich die Automatisierung des Lagers?', 'de', 'Proposals/Warehouse_Automation_Proposal.docx', 'after 3.4 years'),
    ('Zu welchem Datum haben wir den Telefonvertrag gekündigt?', 'de', 'Schriftverkehr/Kuendigung_Telefonvertrag_Fernklang.docx', 'zum 30. November 2026'),
    ('How long do we keep the documents of rejected applicants?', 'en', 'Datenschutz/Verzeichnis_Verarbeitungstaetigkeiten.docx', 'sechs Monate nach der Absage'),
    ('Wie viel Budget haben wir 2026 für Messen eingeplant?', 'de', 'Finanzen/Budget_2026.xlsx', 'Messen und Ausstellungen'),
    ('Where in the warehouse is the torque wrench?', 'en', 'Warehouse/Inventory_Bristol.xlsx', 'Torque wrench 40-200 Nm'),
    ('What did we sell to Kestrel Outdoor in 2025?', 'en', 'Vertrieb/Umsatz_nach_Kunden_2025.xlsx', 'Kestrel Outdoor'),
    ('Wann muss der Transporter L-NW 482 zur Hauptuntersuchung?', 'de', 'Operations/Vehicle_Fleet.xlsx', 'L-NW 482'),
    ('Wer hat am 24. Juni Frühschicht?', 'de', 'Personal/Schichtplan_Juni_2026.xlsx', '2026-06-24'),
    ('Who is responsible for the new packaging design?', 'en', 'Projects/Project_Timeline.xlsx', 'Packaging redesign'),
    ('In welcher Stadt wollen wir 2027 eine Filiale eröffnen?', 'de', 'Strategie/Strategie_2027.pptx', 'Filiale in Graz'),
    ('From what amount of orders on do sales people get the higher commission?', 'en', 'Sales/Sales_Kickoff_2026.pptx', 'once yearly orders pass 250,000 euros'),
    ('Worüber beschweren sich unsere Kunden am häufigsten?', 'de', 'Marketing/Customer_Survey_2026.pptx', 'missing delivery notes'),
    ('Was schreibt die Hausverwaltung zu den Parkplätzen im Hof?', 'de', 'Mails/2026-02-11_Hausverwaltung_Stellplaetze.eml', 'Stellplätze 7 bis 9'),
    ('By how much is Halvorsen raising its prices?', 'en', 'Mails/2026-07-03_Halvorsen_new_prices.eml', 'by 6 percent'),
    ('What does the tax adviser need from us for the July payroll, and by when?', 'en', 'Mails/2026-07-28_Steuerkanzlei_Lohnunterlagen.eml', 'bis zum 12. August'),
    ('Which batch of chargers is being recalled?', 'en', 'Mails/2026-05-19_Voltara_safety_notice.eml', 'chargers of batch 7741'),
    ('Was kostet die Klimaanlage laut dem Angebot?', 'de', 'Mails/2026-06-02_Kaeltetechnik_Angebot.eml', '9.850 Euro netto'),
    ('Welche Zolltarifnummer haben unsere Möbelbeschläge?', 'de', 'Notizen/Telefonat_Zoll.md', '8302 42 00'),
    ('Was ziehen wir ab, wenn ein Kunde Ware erst nach 30 Tagen zurückgibt?', 'de', 'Wiki/Returns_Policy.html', 'restocking fee of 15 percent'),
    ('Who has the spare key to the server room?', 'en', 'Notes/server_room.txt', 'kept by Priya Raman'),
]

# None of the documents answers these. Some name people and firms that do occur.
ABSENT = [
    ('What did we agree with the landlord about solar panels on the roof?', 'en'),
    ('Wie hoch ist die Abfindung von Mara Lindqvist?', 'de'),
    ('When does our patent on the folding hinge expire?', 'en'),
    ('Welche Versicherung haben wir gegen Hackerangriffe?', 'de'),
    ('What does Brightwell pay when it delivers late?', 'en'),
    ('Wann kommt das Finanzamt zur Betriebsprüfung?', 'de'),
    ('How much did our stand at the fair in Milan cost?', 'en'),
    ('Welche Allergien hat Ike Okafor?', 'de'),
    ('What is the wifi password for guests in Bristol?', 'en'),
    ('Welche Bank finanziert den neuen Gabelstapler?', 'de'),
]
