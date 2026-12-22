# Billme (Fork für den Eigengebrauch)

<img src="logos/FullLogo3.svg" alt="Billme Logo" width="320" />

Lokale Desktop-App (Electron + React + SQLite, für Linux als AppImage und für Windows als Installer) für **Kundenverwaltung sowie Angebots- und Rechnungserstellung** – mit frei wählbarem, optional verschlüsseltem Datenordner, E-Rechnung (ZUGFeRD/XRechnung) und automatischen Updates aus diesem Repository.

> ## ⚠️ Fork-Hinweis
>
> **Dies ist ein inoffizieller Fork von [bl4ckh4nd/billme](https://github.com/bl4ckh4nd/billme), gepflegt von [FelixLenz-Code](https://github.com/FelixLenz-Code) für den Eigengebrauch.**
> Es ist nicht das offizielle Upstream-Repository. Die in diesem Fork vorgenommenen Änderungen sind unten unter [Änderungsverlauf des Forks](#änderungsverlauf-des-forks) aufgeführt.
>
> **Kein Konkurrenzprodukt.** Dieser Fork ist kein eigenes Produkt und kein Ersatz für Billme. Ich habe lediglich Fehlerbehebungen und Funktionen ergänzt, die ich für meine eigene Nutzung brauche. Der Fork wird nicht verkauft, nicht als (bezahlter) Dienst angeboten und nicht kommerziell vertrieben. Die hier veröffentlichten Releases dienen meiner eigenen Installation und den automatischen Updates.
>
> - Alle Rechte am Originalprojekt liegen bei dessen Urhebern. Die Lizenz des Originals ([FSL-1.1-ALv2](LICENSE)) gilt unverändert auch für diesen Fork und alle Änderungen darin.
> - Name und Logo „Billme“ gehören den Urhebern des Originalprojekts und werden hier nur verwendet, um die Herkunft der Software kenntlich zu machen. Es besteht keine Verbindung zu den Urhebern und keine Billigung durch sie.
> - Wer Billme nutzen möchte, sollte das [offizielle Projekt](https://github.com/bl4ckh4nd/billme) verwenden.

## Funktionen

- **Kunden** mit mehreren Kontakten/Adressen, Anrede, Leitweg-ID, Kennzahlen zu Umsatz und offenen Posten; Projekte je Kunde
- **Angebote und Rechnungen** im visuellen Editor (Drag-and-drop-Blöcke, Ebenen, mehrere Vorlagen), Angebot → Rechnung mit einem Klick; zoombare Live-Vorschau (Seitenbreite, ganze Seite, Strg+Mausrad, Touchpad); Vorlagen auch unter *Einstellungen → Vorlagen*, als Datei exportier- und importierbar
- **Stornorechnung und Gutschrift**: ausgestellte Rechnungen werden storniert statt gelöscht (GoBD); Gutschriften als vorausgefüllter Entwurf
- **Zahlungen** direkt an der Rechnung erfassen (Teilzahlungen), **Mahnwesen** mit Stufen, **Abo-Rechnungen** mit Intervallplanung
- **Einnahmen-Übersicht** mit Statistiken und **Umsatzgrenzen** (Standard 5.000 / 12.000 / 24.000 €, anpassbar) – Hinweis, sobald der Jahresumsatz eine Grenze erreicht
- **E-Rechnung**: ZUGFeRD (EN 16931) im PDF, **XRechnung 3.0** als XML-Export; Kleinunternehmerregelung (§ 19 UStG) wird korrekt abgebildet
- **E-Mail-Versand** (SMTP mit erzwungener Verschlüsselung oder Resend) mit Vorlagen und Platzhaltern; PDF inkl. ZUGFeRD im Anhang
- **Angebotsportal** (optional, selbst gehostet): Angebote online annehmen/ablehnen lassen
- **Datenordner frei wählbar** (z. B. externe Festplatte, verschlüsselte Partition) – mit Erkennung vorhandener Datenbanken und Umzug inkl. Prüfung
- **Verschlüsselung** von Datenbank, Backups und PDFs mit Passwort, optional als **App-Passwort** bei jedem Start (siehe unten)
- **Bildschirmskalierung** (Windows/Linux, z. B. 125–200 %): Fenster und Oberfläche passen sich an, Zoom unter *Einstellungen → System → Darstellung* oder mit Strg +/−/0 und Strg+Mausrad; mit zwei Fingern auf dem Touchpad wie bei einem Bild heranzoomen (beides abschaltbar; Pinch unter Linux nur in Wayland-Sitzungen)
- **Backups**: manuell, automatisch beim Beenden, optional offsite (WebDAV/rclone); Wiederherstellung mit Inhaltsvorschau
- **Automatische Updates** aus den Releases dieses Forks

<img src="assets/screenshot_billme.png" alt="Billme Screenshot" width="900" />

## Installation

### Linux

1. Unter [Releases](https://github.com/FelixLenz-Code/billme/releases) die neueste `Billme-X.Y.Z.AppImage` herunterladen.
2. Ausführbar machen und starten:
   ```bash
   chmod +x Billme-*.AppImage
   ./Billme-*.AppImage
   ```
   Auf Ubuntu/Kubuntu mit AppArmor-Einschränkung für User-Namespaces ist `--no-sandbox` nötig (AppImageLauncher-Menüeinträge setzen das automatisch).

### Windows (10/11, 64 Bit)

1. Unter [Releases](https://github.com/FelixLenz-Code/billme/releases) die neueste `Billme-Setup-X.Y.Z.exe` herunterladen und ausführen.
2. Der Installer ist nicht signiert. Meldet Windows „Der Computer wurde durch Windows geschützt“: *Weitere Informationen* → *Trotzdem ausführen*.

### Ersteinrichtung

Der Assistent fragt nach dem Datenordner (oder stellt ein Backup wieder her), bietet die Verschlüsselung an und erfasst anschließend die Firmendaten.

### Zwischen Linux und Windows wechseln

Backups sind auf beiden Systemen gleich und lassen sich in beide Richtungen wiederherstellen (Assistent oder *Einstellungen → System*); bei verschlüsselten Backups fragt Billme nach dem Passwort. Ein Backup enthält die Datenbank, aber weder gespeicherte PDFs noch Zugangsdaten (SMTP, WebDAV, Portal). Sollen die PDFs mit, bei beendeter App den ganzen Datenordner kopieren und auf dem anderen Rechner öffnen. Denselben Datenordner nie auf zwei Rechnern gleichzeitig benutzen.

## Updates

Die App prüft beim Start und alle 4 Stunden auf ein neues Release dieses Repositorys und bietet es in der Titelleiste bzw. unter *Einstellungen → System → Updates* an („Herunterladen“ → „Neu starten & installieren“). Wie Releases entstehen: [`docs/releasing.md`](docs/releasing.md).

## Datenschutz & Verschlüsselung

- **Alles liegt lokal** in einem Datenordner: Datenbank, PDFs (`exports/`), Backups (`backups/`), Logs. Der Ort steht in `~/.config/Billme/storage.json` (Windows: `%APPDATA%\Billme\storage.json`); die Markierungsdatei `.billme-data.json` verhindert, dass Billme auf einem leeren Einhängepunkt (Platte nicht angesteckt, Partition gesperrt) still neu anfängt – stattdessen erscheint ein Dialog.
- **Verschlüsselung** (Assistent oder *Einstellungen → System → Verschlüsselung*): Datenbank und Backups SQLCipher-4-kompatibel (AES-256), gespeicherte PDFs mit AES-256-GCM. Das Passwort liegt im System-Schlüsselbund; fehlt es (neuer Rechner, Wiederherstellung), fragt Billme beim Start danach.
- **App-Passwort** (*Passwort bei jedem Start abfragen*): Billme legt das Passwort nicht im Schlüsselbund ab und öffnet sich erst nach der Eingabe. Die Einstellung gilt für den Datenordner und lässt sich jederzeit umschalten.
- **PDFs**: „PDF“ speichert eine unverschlüsselte Kopie an einem frei wählbaren Ort (z. B. zum Anhängen an eine Mail), „Drucken / PDF öffnen“ entschlüsselt vorübergehend in einen privaten Ordner im Arbeitsspeicher.
- **Passwort ändern** jederzeit möglich; ältere Backups lassen sich mit ihrem damaligen Passwort wiederherstellen.
- ⚠️ **Ohne Passwort sind verschlüsselte Daten und Backups nicht wiederherstellbar.** Passwort sicher notieren.
- Zugangsdaten (SMTP, WebDAV, Portal) liegen im System-Schlüsselbund, nie im Datenordner; Logs enthalten keine vollständigen E-Mail-Adressen.

## E-Rechnung

- **ZUGFeRD**: Bei aktivierter Option (*Einstellungen → Rechtliches*) enthält jedes Rechnungs-PDF das EN-16931-XML – auch beim Versand per E-Mail.
- **XRechnung 3.0**: Rechnung → *Weitere Aktionen* → *XRechnung exportieren*. Käuferreferenz ist die **Leitweg-ID** des Kunden (bei Behörden Pflicht), sonst die Kundennummer. Fehlende Pflichtangaben (z. B. IBAN, Telefon) werden konkret benannt.
- Stornorechnungen und Gutschriften werden als Gutschrift (Typ 381) mit Verweis auf die Ausgangsrechnung ausgegeben.
- Geprüft mit dem [Mustang-Validator](https://www.mustangproject.org/); die Prüfung ersetzt keine steuerliche Beratung.

## GoBD

Billme enthält technische Kontrollen, die GoBD-orientierte Abläufe unterstützen:

- Append-only-Audit-Log auf DB-Ebene (Update/Delete durch SQL-Trigger blockiert)
- Hash-verkettete Audit-Einträge mit eingebauter Integritätsprüfung
- Audit-Export als CSV zur externen Prüfung/Dokumentation
- Verpflichtende Begründungsabfragen in zentralen Änderungs-/Lösch-Flows
- Ausgestellte Rechnungen werden nie gelöscht oder geändert, sondern storniert (Stornorechnung mit eigener Nummer und Bezug) bzw. per Gutschrift korrigiert

Wichtig: GoBD-Konformität ist immer prozess- und einrichtungsabhängig (einschließlich organisatorischer Kontrollen und Verfahrensdokumentation). Billme erhebt keinen Anspruch auf eine offizielle GoBD-Zertifizierung durch Finanzbehörden.

## Entwicklung

### Workspace

- `apps/desktop`: Electron-Desktop-App
- `apps/offer-portal`: Angebotsportal (Hono, Node oder Cloudflare Workers; siehe `docs/offer-portal.md`)
- `apps/demo`, `apps/landing-page`: Browser-Demo und Landingpage aus dem Originalprojekt
- `packages/*`: gemeinsame Bausteine der Desktop-App (`desktop-*`, `ui`, `server-core` = Fachlogik wie Steuerberechnung, `accounting-shared`)

### Voraussetzungen

- Node.js 22+
- `pnpm` 10+

### Erste Schritte

```bash
pnpm install
pnpm dev                 # Desktop-App im Entwicklungsmodus
```

### Gängige Befehle

```bash
pnpm dev                 # Desktop-App (Electron + Renderer)
pnpm build               # Desktop-Bundles bauen
pnpm dist                # AppImage bzw. Windows-Installer lokal bauen (je nach System)
pnpm -C apps/desktop test --run
pnpm -C apps/desktop typecheck
pnpm test:e2e:smoke      # Desktop-E2E (Playwright + Electron)
pnpm test:e2e:full       # komplette E2E-Suite
pnpm -C apps/offer-portal test
pnpm docker:offer-portal # Angebotsportal als Docker-Container
```

## Dokumentation

- [`docs/releasing.md`](docs/releasing.md) – Releases und Updates
- [`docs/offer-portal.md`](docs/offer-portal.md) – Angebotsportal betreiben
- [`docs/architecture.md`](docs/architecture.md) – Architektur

## Änderungsverlauf des Forks

Dieser Fork weicht vom Upstream durch die folgenden Korrekturen ab (Desktop-App / Linux-AppImage):

- **Der MwSt-Schieberegler für Produkte wendet `0 %` jetzt korrekt an.** Im Produkt-Bearbeitungsformular (`apps/desktop/components/ArticlesView.tsx`) wurde der Steuersatz mit `Number(formData.taxRate) || 19` gespeichert, sodass die Auswahl **0 %** (relevant für *Kleinunternehmer* nach §19 UStG) stillschweigend auf **19 %** zurückfiel, weil `0` als „falsy" gilt. Jetzt werden `0 %`, `7 %` und `19 %` alle wie gewählt gespeichert.
- **Beispiel-/Seed-Daten tauchen nach einem Neustart nicht mehr auf.** Das Seeding der Mock-/Beispieldaten in `apps/desktop/electron/main.ts` konnte beim Start laufen und geleerte Tabellen wieder befüllen (löschen → Neustart → Daten zurück). Der Dev-only-`isDev`-Guard ist jetzt zusätzlich durch `!app.isPackaged` abgesichert, sodass ein paketierter Build (z. B. das AppImage) niemals Beispieldaten seedet.
- **Live-Vorschau für Summen/MwSt aktualisiert sofort.** Im Dokument-Editor (`apps/desktop/components/InvoiceDocumentEditor.tsx`) bevorzugte die Vorschau einen gespeicherten `taxSnapshot`, der den Summen-/MwSt-Block einfror, bis das Dokument gespeichert und erneut geöffnet wurde. Die Vorschau verwendet jetzt immer den frisch berechneten Steuer-Snapshot, passend zur Formular-Zusammenfassung und zum gespeicherten Stand.
- **Konfigurierbarer Export-Ordner für Dokumente.** *(Abgelöst durch den frei wählbaren Datenordner, siehe unten.)* Einstellungen → System hat jetzt eine Option *„Speicherort für Dokumente"*, um das Verzeichnis zu wählen, in das exportierte Rechnungs-/Angebots-PDFs (inkl. ZUGFeRD) geschrieben werden. Leer bedeutet den Standard-App-Speicherort (`userData/exports`). Umgesetzt über eine neue `export.outputDir`-Einstellung, eine `dialog:pickDirectory`-IPC-Route und Auflösung in `apps/desktop/electron/pdfExport.ts` / `ipcHandlers.ts`. (Behebt außerdem einen vorbestehenden Bug, bei dem das Versenden eines Dokuments per E-Mail mit PDF-Anhang `userDataPath` falsch übergab.)
- **Die Export-Ordner-Einstellung wird jetzt tatsächlich wirksam.** Der `export.outputDir`-Wert wurde vom Schema des IPC-Vertrags (`appSettingsSchema` in `packages/desktop-contracts`) beim Speichern und Laden stillschweigend verworfen — zod entfernt unbekannte Schlüssel —, sodass der gewählte Ordner keine Wirkung hatte. Das Feld ist jetzt Teil des Schemas und wird bei jedem Export berücksichtigt. Im Zuge dessen verwenden die IPC-Client-Argumenttypen den *Input*-Typ des Schemas (`z.input`), sodass Felder mit Defaults für Aufrufer optional bleiben.
- **Der Leistungszeitraum ist jetzt Monat + Jahr (`Leistungszeitraum`).** Das Leistungsdatum-Feld akzeptiert nur noch Monat/Jahr (`type="month"`), wird auf der Rechnung z. B. als *„Januar 2026"* angezeigt, und die Bezeichnung wurde von *Leistungsdatum* zu *Leistungszeitraum* umbenannt (Editor + Vorlage). Eine Startup-Migration aktualisiert die Bezeichnung in bereits gespeicherten Vorlagen.
- **Rechnungs-/Angebotsvorlagen können gelöscht werden.** In der Vorlagen-Ansicht wurde ein Löschen-Button ergänzt (die Backend-Lösch-Route existierte bereits, hatte aber keine UI). Beim Löschen der aktiven Vorlage wird deren Aktiv-Zuweisung automatisch entfernt.
- **Vorlage beim Erstellen eines Dokuments auswählen.** Der Dokument-Editor hat jetzt einen *„Vorlage"*-Selector, um zu wählen, welche Rechnungs-/Angebotsvorlage verwendet wird; die Wahl steuert sowohl die Live-Vorschau als auch das exportierte PDF.
- **Das Erfassen einer vollständigen Zahlung markiert die Rechnung als bezahlt.** Eine über *Zahlungseingang* erfasste Zahlung, die den Bruttobetrag deckt, setzt den Status jetzt automatisch auf `paid` (und zurück auf `open`, wenn eine Zahlung später reduziert oder gelöscht wird). Zuvor blieb der Status `open`.
- **Backup & Wiederherstellung mit nativer Dateiauswahl.** Die Wiederherstellung hat einen *„Datei wählen"*-Öffnen-Dialog und akzeptiert Backups von beliebigen Orten (validiert über Dateityp und SQLite-Header statt eines festen Ordners); *„Speichern unter…"* lässt dich wählen, wohin ein Backup geschrieben wird (neue `db:backupTo`-Route). Vor dem Überschreiben aktueller Daten durch eine Wiederherstellung wurde eine Bestätigungsabfrage ergänzt.
- **Ansprechpartner des Kunden als getrennter Vor-/Nachname erfasst.** Der Kunden-Editor hat jetzt *Vorname*- und *Nachname*-Felder für den Ansprechpartner (der kombinierte Name wird aus Kompatibilitätsgründen weiterhin gepflegt). Das ermöglicht eine höfliche Anrede in E-Mails über die neuen Platzhalter `{{client.contactLastName}}` (und `{{client.contactFirstName}}`), z. B. *„Sehr geehrter Herr Müller"*. Eine Migration füllt Vor-/Nachname aus bestehenden kombinierten Namen, und E-Mails fallen auf das Aufteilen des kombinierten Namens zurück, wenn die expliziten Felder leer sind.
- **Kundenspezifische Anrede.** Der Kunden-Editor hat ein *Anrede*-Feld (Freitext mit *Herr*/*Frau*-Vorschlägen), das pro Kunde gespeichert und in E-Mails über den Platzhalter `{{client.salutation}}` bereitgestellt wird, z. B. *„Sehr geehrte {{client.salutation}} {{client.contactLastName}},"* → *„Sehr geehrte Frau Müller,"*. Die neue Spalte `salutation` wird per Migration hinzugefügt.
- **Anpassbarer Standard-E-Mail-Text mit Variablen.** Einstellungen → E-Mail erlaubt das Bearbeiten von Standard-Betreff und -Text mithilfe von Platzhaltern wie `{{document.number}}`, `{{document.total}}`, `{{client.name}}`, `{{client.contact}}` (Ansprechpartner des Empfängers) und `{{company.name}}`/`{{company.owner}}`. Die Platzhalter werden beim Öffnen des Versanddialogs aufgelöst.
- **Audit-*Prüfung* zeigt ein sichtbares Ergebnis.** Das Ergebnis der Integritätsprüfung wird jetzt als In-App-Banner dargestellt (gültig / inkonsistent mit der Fehlerliste) statt über einen unzuverlässigen nativen Dialog, inklusive Ladezustand.
- **Responsive Top-Navigation & Dashboard-Layout.** Die obere Navigationsleiste überlappt Logo/Bedienelemente nicht mehr, wenn das Fenster schmal ist (die Seiten sind ohne feste Breite, die Navigation zentriert sich und scrollt bei Bedarf horizontal). Die Beträge unter *„Top Einnahmequellen"* im Dashboard brechen bei langen Werten nicht mehr um und werden nicht mehr abgeschnitten.
- **Schutz gegen nicht-endliche Wiederkehrungs-Summen.** Die Generierung wiederkehrender Rechnungen begrenzt eine nicht-endliche Bruttosumme jetzt auf `0` (`packages/desktop-data/src/recurring.ts`) und behebt damit einen fehlschlagenden Test.
- **„Datei/Ordner öffnen"-Aktionen scheitern sauber.** `shell:openPath`-Aufrufe (z. B. *PDF öffnen*) sind so gekapselt, dass ein Fehler einen Toast anzeigt, statt in ein fatales Fehler-Overlay zu stürzen.
- **Automatisches Offsite-Backup (konfigurierbar in Einstellungen → System).** Eine neue Karte *„Automatisches Backup (Offsite)"* fügt geplante Backups hinzu, die **beim Beenden der App** ausgelöst werden. Es schreibt immer zuerst einen lokalen SQLite-Snapshot (better-sqlite3 `backup()`), beschränkt auf eine konfigurierbare Aufbewahrungsanzahl, und überträgt ihn dann auf ein wählbares **Offsite-Ziel**: einen **lokalen Ordner** (universell – jede externe Synchronisation wie Nextcloud-Client/Syncthing), natives **WebDAV** (Nextcloud/ownCloud/Standard; Passwort im OS-Schlüsselbund) oder **rclone** (S3/Drive/B2 …). Offsite-Fehler blockieren niemals das lokale Backup oder das Beenden der App; die Datei wird beim nächsten Start erneut versucht. Enthält *„Jetzt sichern"*- und *„Verbindung testen"*-Aktionen sowie eine Statuszeile. Neue Engine `apps/desktop/electron/backupRunner.ts`, IPC `backup:runNow`/`backup:testTarget` und ein `backup`-Einstellungsbereich.
- **Audit-Log-JSON-Serialisierung behoben (und *Prüfung* gehärtet).** Der eigene stabile Serializer gab für fehlende Felder das nackte Token `undefined` aus (z. B. `"servicePeriod":undefined`) und erzeugte damit ungültiges JSON in den Before/After-Snapshots des Audits; die Integritätsprüfung stürzte dann bei `JSON.parse` ab. Undefined-/Funktions-/Symbol-Werte werden jetzt weggelassen (Objekte) oder als `null` geschrieben (Arrays), passend zu `JSON.stringify`. `verifyAuditChain` toleriert außerdem veraltete korrupte Zeilen — sie werden gemeldet statt abzubrechen — und der *Prüfen*-Button zeigt das Ergebnis als In-App-Banner.
- **Frei wählbarer Datenordner + Ersteinrichtung.** Datenbank (Kunden, Rechnungen, Angebote …), erzeugte PDFs (`exports/`), Backups (`backups/`) und Logs liegen jetzt in **einem** frei wählbaren Datenordner, z. B. auf einer externen Festplatte oder einer verschlüsselten Partition (LUKS/VeraCrypt). Beim ersten Start (und einmalig nach dem Update) fragt ein neuer Schritt im Einrichtungsassistenten nach dem Speicherort; ändern lässt er sich unter Einstellungen → System → *Datenordner*. Beim Wechsel werden die Daten kopiert, per SQLite-Integritätsprüfung und Zeilenvergleich verifiziert, die App startet neu und löscht erst danach die alten Dateien. Liegt im Zielordner bereits eine Billme-Datenbank, kann diese stattdessen geöffnet werden. Ist der Ordner beim Start nicht erreichbar (Platte nicht angesteckt, Partition nicht entsperrt), erscheint ein Dialog *Erneut versuchen / Anderen Ordner wählen / Beenden* – es wird nie stillschweigend eine leere Datenbank angelegt (dafür sorgt die Markierungsdatei `.billme-data.json`). Der Speicherort selbst steht in `~/.config/Billme/storage.json`; Passwörter/API-Keys bleiben im System-Schlüsselbund. Die bisherigen separaten Einstellungen für Export- und Backup-Ordner entfallen.
- **AppImage-Releases per GitHub Actions + In-App-Updater aus diesem Fork.** Wird auf GitHub ein Release veröffentlicht (*Releases → Draft a new release → Tag z. B. `v0.3.0` → Publish*), baut `.github/workflows/publish-release.yml` die Billme-AppImage (Version = Tag), prüft sie und hängt `Billme-<version>.AppImage` + `latest-linux.yml` an das Release. Die App lädt Updates jetzt von **diesem Fork** (`FelixLenz-Code/billme`) statt von Upstream: Prüfung beim Start und alle 4 Stunden, Button in der Titelleiste sowie *Einstellungen → System → Updates* (Version, „Nach Updates suchen“, Herunterladen, Neu starten & installieren). Solange die AppImage eines neuen Releases noch gebaut wird, schweigt die Hintergrundprüfung. Release-please läuft im Fork nur noch manuell. Außerdem schreibt die gepackte App ihre Logs nicht mehr fälschlich nach `<Startverzeichnis>/.test-logs`.
- **Billme Pro entfernt.** Dieser Fork enthält nur noch die normale Billme-Desktop-App. Entfernt wurden die Pro-Desktop-App (`apps/pro-desktop`), die Pro-Browser-Shell für den Server-Mode (`apps/web-pro`, inkl. Docker-Compose-Service), die nur von Pro genutzten Pakete `accounting-ui-pro` und `accounting-engine` sowie die zugehörigen Tests, CI-Schritte und Skripte. (Die verbliebenen Pro-Teile des Servers wurden mit dem Servermodus entfernt, siehe unten.)
- **Servermodus entfernt.** Der Fork ist eine reine Desktop-App. Entfernt wurden `apps/server-api` (Fastify-API), `apps/server-worker`, `apps/web` (Browser-Shell), `packages/server-cli`, `packages/server-data`, `packages/desktop-contracts-pro`, Docker-Compose-Setup (`docker-compose.server-mode.yml`, `.env.server-mode.example`, `docker/`), die Server-E2E-Tests und -CI-Jobs sowie `docs/server-mode-docker.md`. Erhalten bleibt `packages/server-core`: Trotz des Namens enthält es gemeinsame Fachlogik (Steuerberechnung, Domänentypen, Ports), die die Desktop-App nutzt; ebenso `accounting-shared`, auf dem es aufbaut. Das Offer-Portal und die Demo sind davon unabhängig und bleiben.
- **EÜR, Bankimport und Konten entfernt.** Der Fork ist auf Kundenverwaltung sowie Angebots- und Rechnungserstellung ausgerichtet. Entfernt wurden die Anlage EÜR (Bericht, Regeln, Export), der Bank-CSV-Import mit Zahlungsabgleich, die Kontenverwaltung, das Paket `finance-intelligence` und die zugehörigen IPC-Routen. Zahlungen werden direkt an der Rechnung erfasst; der Menüpunkt „Einnahmen“ zeigt die Umsatzstatistik. Die Datenbanktabellen bleiben bestehen (keine Datenmigration nötig), werden aber nicht mehr verwendet.
- **Stornorechnung, Gutschrift und Umsatzgrenzen.** Ausgestellte Rechnungen werden nicht mehr gelöscht, sondern storniert (Stornorechnung mit eigener Nummer, negierten Positionen und Bezug; GoBD). Gutschriften entstehen als vorausgefüllter Entwurf. PDF-Titel und ZUGFeRD (TypeCode 381 mit Verweis) passen sich an. Persönliche Umsatzgrenzen (Standard 5.000/12.000/24.000 €, gestellte Rechnungen im Kalenderjahr) erscheinen auf Dashboard und unter „Einnahmen“ und sind in den Einstellungen anpassbar.
- **XRechnung-Export und ZUGFeRD-Korrekturen.** Rechnungen lassen sich als XRechnung 3.0 (CII) exportieren (Leitweg-ID am Kunden, sonst Kundennummer). Dabei wurden drei Fehler im ZUGFeRD-Export behoben, wegen derer Kleinunternehmer-Rechnungen nicht EN-16931-konform waren (Schemaposition des Befreiungsgrunds, fehlende Verkäuferkennung ohne USt-IdNr., fehlende IBAN). Per E-Mail versendete Rechnungen enthalten jetzt ebenfalls das ZUGFeRD-XML. Geprüft mit dem Mustang-Validator.
- **Verschlüsselter Datenordner.** Optional (Einrichtungsassistent oder Einstellungen → System → Verschlüsselung): Datenbank und Backups SQLCipher-4-kompatibel (better-sqlite3-multiple-ciphers, AES-256), gespeicherte PDFs mit AES-256-GCM über einen zufälligen Datenschlüssel, der mit dem Passwort verpackt in `.billme-data.json` liegt. Das Passwort liegt im System-Schlüsselbund; fehlt es (neuer Rechner, Wiederherstellung), fragt Billme beim Start danach. „PDF“ speichert eine unverschlüsselte Kopie an einem frei wählbaren Ort, „Drucken / PDF öffnen“ entschlüsselt vorübergehend nach `$XDG_RUNTIME_DIR`. Backups mit älterem Passwort lassen sich mit diesem Passwort wiederherstellen. Backups laufen dafür über `VACUUM INTO` statt `db.backup()`.
- **Bildschirmskalierung, Vorlagen in den Einstellungen, App-Passwort.** Bei skaliertem Bildschirm (z. B. 150 % auf 1920×1080 = nur 1280×720 logische Pixel) war das feste 1280×800-Fenster größer als der Bildschirm und die Mindestgröße 1024×640 passte ab 175 % nicht mehr. Das Fenster richtet sich jetzt nach dem Arbeitsbereich (bei Bedarf maximiert), und die Oberfläche zoomt automatisch so weit heraus, dass das Layout passt (min. 67 %; unter Wayland zählt bei maximiertem Fenster dessen Größe, weil Electron dort den Bildschirm nicht sicher erkennt). Unter *Einstellungen → System → Darstellung* lässt sich ein fester Zoom wählen (`display.json` im Konfigurationsordner, pro Rechner); PDFs bleiben unverändert. Die Vorlagenverwaltung ist zusätzlich unter *Einstellungen → Vorlagen* erreichbar, Vorlagen lassen sich als `.billme-vorlage.json` exportieren und importieren. Verschlüsselte Datenordner können ein App-Passwort verlangen (`askPassword` in `.billme-data.json`, IPC `security:setAskOnStart`).
- **Zoom per Tastatur, Mausrad und Touchpad.** Strg + / Strg − ändern die Größe der ganzen Oberfläche in Stufen (50–200 %), Strg 0 stellt auf Automatisch; Strg+Mausrad ebenso (höchstens ein Schritt je 150 ms, ein Rasten kam als mehrere Ereignisse an). Pinch mit zwei Fingern auf dem Touchpad vergrößert wie bei einem Bild die Stelle unter den Fingern (bis 500 %, Chromiums visueller Viewport, den Electron standardmäßig sperrt); das Layout bleibt dabei unverändert. Beides einzeln abschaltbar unter *Einstellungen → System → Darstellung* (`shortcuts`/`pinch` in `display.json`). Unter Linux erreicht die Pinch-Geste die App nur in Wayland-Sitzungen.
- **Zoombare Vorschau im Dokument-Editor.** Die Live-Vorschau beim Erstellen von Rechnungen und Angeboten lässt sich zoomen (25–300 %, Seitenbreite als Standard, ganze Seite, Klick auf die Prozentzahl = 100 %, Strg+Mausrad und Touchpad-Pinch um den Mauszeiger). Gezoomt scrollt die Seite, statt links abgeschnitten zu werden.
- **Leistungszeitraum im Editor sichtbar, Zahlenfelder leerbar.** Ohne eigenen Leistungszeitraum druckt das Dokument den Monat des Rechnungsdatums; das Monatsfeld zeigt jetzt denselben Wert (auch für ältere Angaben wie `10.2023`). In Menge/Preis (Dokumente, Abos), Artikelpreis, Projektbudget und Umsatzgrenzen ließ sich eine einzelne 0 nicht löschen (`Number("")` ergab sofort wieder 0); diese Felder nutzen jetzt die leerbare Zahleneingabe.

### Härtung von Sicherheit & Wartung (betraf teils den inzwischen entfernten Servermodus)

Ein repo-weiter Security-Review führte zu folgender Härtung (Server-API, Offer-Portal, Desktop, Abhängigkeiten und Deployment). Ein `pnpm audit --prod` ging von **59 Hinweisen (12 hoch)** auf **1 (niedrig)** zurück; die Test-Suiten von Server-API und Offer-Portal bleiben grün, und der Desktop-Production-Build / das AppImage wurden unter Electron 39 erneut verifiziert.

- **`SESSION_SECRET` wird jetzt erzwungen.** Die Server-API (`apps/server-api/src/auth.ts`) fiel zuvor auf ein fest verdrahtetes `billme-dev-session-secret` zurück, wenn die Env-Variable nicht gesetzt war, was jedem das Fälschen von Session-Tokens erlaubte (vollständige Auth-Umgehung). Sie verweigert jetzt den Start bei fehlendem, leerem, Standard- oder zu kurzem (<16 Zeichen) Secret. Die Docker-Compose-Datei (`docker-compose.server-mode.yml`) verlangt ebenfalls `BILLME_SESSION_SECRET` (und `BILLME_POSTGRES_PASSWORD`), statt schwache Defaults auszuliefern.
- **Brute-Force-Schutz an Auth-Endpoints.** `POST /auth/login` und `/auth/bootstrap` sind ratenbegrenzt (10/min pro Client-IP → HTTP 429 mit `Retry-After`) über einen in-process Limiter, was Credential-Stuffing erschwert.
- **Korrekte Auth-Fehlerbehandlung, keine internen Leaks.** Login-Fehler liefern jetzt **401** (statt eines 500, der die interne Fehlermeldung preisgab), Bootstrap-Konflikte liefern **409**, und unerwartete 500er geben `error.message` nicht mehr an den Client zurück. Die Token-Verifikation toleriert fehlerhafte Eingaben (liefert 401 statt abzustürzen).
- **Konstantzeit-Vergleich von Secrets.** Passwort-Hash-Prüfungen (sowohl der In-Memory- als auch der Postgres-Auth-Store) und die Prüfung des Offer-Portal-Publish-API-Keys verwenden `timingSafeEqual` statt `!==` und beseitigen damit einen Timing-Seitenkanal.
- **Basis-Security-Header + CORS-Allowlist.** Die API sendet jetzt `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer` und `Cross-Origin-Opener-Policy` bei jeder Antwort, und CORS kann über `BILLME_CORS_ORIGINS` auf eine explizite Liste beschränkt werden (Default: Spiegelung des Origins, da Auth Bearer-Token- und nicht Cookie-basiert ist).
- **Offer-Portal-Veröffentlichung schlägt standardmäßig fehlsicher fehl (fail closed).** Sowohl der Node- (`apps/offer-portal/src/node.ts`) als auch der Cloudflare-Worker-Einstiegspunkt (`worker.ts`) verlangen jetzt den Publish-API-Key, sofern er nicht ausdrücklich deaktiviert ist, sodass ein unkonfiguriertes Deployment nicht mehr anonym befüllt werden kann.
- **`GET /admin/setup` im Offer-Portal ist jetzt authentifiziert.** Die Setup-/Diagnoseseite war öffentlich erreichbar und gab Konfigurations-Status preis (gesetzte `PUBLIC_BASE_URL`, ob ein Publish-Key existiert, Strict-Auth-Status) — nützliche Aufklärung für Angreifer, besonders der `misconfigured`-Zustand. Sie liegt jetzt hinter demselben `x-api-key`-Check wie die Publish-Endpoints (`apps/offer-portal/src/app.ts`); `GET /health` bleibt bewusst offen für Loadbalancer/Monitoring.
- **Content-Security-Policy im Desktop-Renderer.** Der paketierte (`file://`) Renderer erhält jetzt eine strikte CSP (`script-src 'self'`, kein `eval`, `object-src 'none'`, `frame-ancestors 'none'`, …) via `onHeadersReceived` in `apps/desktop/electron/main.ts`. Im Dev-Modus wird sie absichtlich übersprungen, damit der Vite-Dev-Server / HMR weiter funktioniert.
- **Sicherheits-Updates bei Abhängigkeiten.** `electron` 37 → 39.8.x (mehrere Use-after-free-Fixes), `nodemailer` 6 → 9, `drizzle-orm` 0.44 → 0.45.2 (SQL-Injection-Fix), `hono` 4.9 → 4.12.25 und `@hono/node-server` → 1.19.13 (Offer-Portal). Die Root-`pnpm.overrides` pinnen gepatchtes `fast-uri`, `srvx`, `js-yaml` und `uuid` und entfernen das duplizierte `electron@37`. Hinweis: Der Electron-Major-Upgrade bedeutet, dass ein frisches `pnpm install` das Electron-Binary neu lädt; für lokales `pnpm dev` muss das gebündelte `chrome-sandbox` einmalig `root:root` + Modus `4755` sein (das paketierte AppImage ist davon nicht betroffen).
- **`.env`-Dateien sind jetzt git-ignoriert.** `.gitignore` schließt `.env` / `.env.*` aus (behält `*.example`), um das versehentliche Committen von Secrets zu vermeiden; die Beispiel-Env-Datei dokumentiert, wie starke Werte erzeugt werden.

### Offer-Portal

- **Offer-Portal als eigenständiger Docker-Installer.** Das Offer-Portal lässt sich für ein öffentliches, selbst gehostetes Deployment als Single-Container-Docker-Compose-Stack ausliefern — mit dauerhafter SQLite-Speicherung, PDFs auf der Platte (persistiert im benannten Volume `offer-portal-data`), Healthcheck und `restart: unless-stopped`. Neue Dateien: `apps/offer-portal/Dockerfile`, `docker-compose.offer-portal.yml`, `.env.offer-portal.example`. TLS terminiert ein vorgelagerter Reverse-Proxy; der Container ist standardmäßig nur an `127.0.0.1` gebunden. Start mit `pnpm docker:offer-portal` (siehe `docs/offer-portal.md`).

## Hinweis zur KI-Unterstützung

Diese Software wurde vollständig mithilfe von Claude (einem KI-Assistenten von Anthropic) entwickelt. Der Autor hat die Anforderungen definiert, Entscheidungen getroffen und das Ergebnis geprüft — der Code selbst wurde durch den Dialog mit der KI generiert.

## Haftungsausschluss

Die Software wird so bereitgestellt, wie sie ist (as-is), ohne jegliche Garantie auf Korrektheit, Vollständigkeit oder Eignung für einen bestimmten Zweck. Der Autor übernimmt keinerlei Haftung für Schäden, Datenverluste oder sonstige Probleme, die durch die Verwendung dieser Software entstehen. Die Nutzung erfolgt auf eigene Verantwortung.

Dies gilt insbesondere für die steuerliche und buchhalterische Korrektheit: Billme stellt keine Steuer-, Rechts- oder Buchführungsberatung dar. Der Autor übernimmt keine Verantwortung für die Richtigkeit von Rechnungen, Steuersätzen, Beträgen, E-Rechnungen (z. B. ZUGFeRD), Aufbewahrungspflichten oder die Einhaltung gesetzlicher Vorgaben (etwa GoBD, UStG). Für die korrekte steuerliche Behandlung sowie die Erfüllung aller rechtlichen und steuerlichen Pflichten ist allein der Nutzer verantwortlich; im Zweifel ist eine Steuerberaterin oder ein Steuerberater hinzuzuziehen.

Bei Einsatz in einem Betrieb oder zu geschäftlichen Zwecken trägt allein der Nutzer die Verantwortung für alle daraus entstehenden Folgen — einschließlich finanzieller, steuerlicher oder rechtlicher Konsequenzen. Der Autor haftet nicht für betriebliche Ausfälle, fehlerhafte Rechnungsstellung, Nachforderungen, Bußgelder oder sonstige Schäden, die im geschäftlichen Einsatz entstehen.

## Lizenz

Functional Source License 1.1 mit Apache-2.0-Zukunftslizenz (FSL-1.1-ALv2), siehe [`LICENSE`](LICENSE). Die Lizenz stammt vom Originalprojekt und gilt unverändert auch für die Änderungen in diesem Fork. Sie erlaubt unter anderem die interne Nutzung sowie das Verändern und Weitergeben, solange dies nicht als „Competing Use“ geschieht (also nicht als kommerzielles Produkt oder kommerzieller Dienst, der Billme ersetzt oder vergleichbare Funktionen anbietet). Jede Version wird zwei Jahre nach ihrer Veröffentlichung zusätzlich unter der Apache License 2.0 verfügbar.

## Hinweise

- Generierte Build-Ausgaben (`dist/`, `out/`, Logs) nicht committen.
