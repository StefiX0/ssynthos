# TECHNICAL SPECIFICATION // AGENT BRIEF v2.0 — SYNTH OS

## Klíčové instrukce pro vývojového agenta
1. Pracuj v samostatné Git větvi `feature/synth-os-v2` a zachovej stávající funkční `firebaseConfig` a autentizaci (`login.html`, `account.html`).
2. Drž architekturu lehkou a nasaditelnou na Cloudflare Pages (HTML5, Tailwind CSS, modulární Vanilla JS ES Modules, Firebase SDK v10.8.1). Pokud však jakákoliv interaktivní komponenta (např. uzlová mapa Skill Tree) začne být v čistém Vanilla JS příliš křehká, přepni danou část na systémově čistší a lehčí řešení (např. lehká ESM knihovna z CDN typu Lucide Icons / Cytoscape.js / D3).
3. V celém uživatelském rozhraní i zdrojovém kódu jsou **striktně zakázány jakékoliv emoji znaky**. Pro všechny ikony používej čisté tenké vektorové SVG ikony (např. Lucide Icons).

---

## 1. Rebrand a Vizuální Design Systém (SYNTH OS)
Rebrand ze Stepa's Synth na **SYNTH OS**. Vizuální styl kombinuje kostru Deep Space Terminálu, atmosféru Avionics / Telemetry HUD a hmatatelné prvky hardwarového rozhraní bez generického "AI slop" vzhledu.

### 1.1 Barevná paleta a povrchy
- **Hlavní pozadí (Canvas):** `#06070A` (hluboká uhlíková černá; na pracovní ploše jemný technický dot-grid; na hlavní stránce a loginu čistě černobílé interaktivní Deep Space hvězdné pole bez barevných mlhovin).
- **Matný panel (Surface):** `#0D1015` (boční dock, spodní část projektových karet, tabulky, obsahové bloky).
- **Ohraničení (Border):** `#1E242E` / `rgba(255,255,255,0.12)` (tenké 1px linky; horní hrany hlavních karet mají jemný odlesk `border-t-white/15`).
- **Selektivní Glassmorphism:** `rgba(255,255,255,0.04)` + `backdrop-blur(12px)` — používat **pouze lokálně**: horní polovina projektových karet (přes fotku), modální okna a vyskakovací překryvy.
- **Primární akcent (Taktická azurová):** `#00E5FF` (aktivní položky v docku, LED progress bar, LED podsvícení tlačítek, fokus inputů, klíčová data).
- **Sekundární / AI akcent (Elektrická máta):** `#00FFA3` (AI funkce — Mentor, generátor roadmapy, AI scraper v BOMu, stav 100 % / Mastered, indikátor `CLOUD: SYNCED`).
- **Varování / Rozpracováno:** `#F59E0B` | **Chyba / Mazání:** `#EF4444` | **Text:** `#F3F4F6` (primární) / `#8B949E` (tlumený).

### 1.2 Typografie a geometrie
- **Fonty:** `Space Grotesk` (nadpisy a hlavní UI texty) + `JetBrains Mono` (kódy modulů `01 // PROJECTS`, čísla, ceny v kusovníku, procenta, štítky, popisky tlačítek), oba načítané s váhami `400, 500, 600, 700` a podporou české diakritiky (`subset=latin-ext`).
- **Smooth font rendering:** Globálně zapnuté vyhlazování písma (`-webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; text-rendering: optimizeLegibility;`).
- **Zaoblení rohů:** `12px` (`rounded-xl`) pro hlavní karty, panely a modály; `8px` (`rounded-lg`) pro tlačítka, inputy a menší prvky.
- **Technické detaily:** Jemné zaměřovací křížky `+` v rozích hlavních sekcí, tenké `1px` dělicí čáry a konzistentní monospace metadata.

### 1.3 Interaktivní prvky a mikro-interakce
- **Tlačítka (Switch + LED Backlight Hover):** V klidovém stavu tmavý matný vnitřek (`#0B0E14`) a světlejší vnější rámeček (`#2A3444`). Při najetí myší (`hover`) se jas prohodí: vnitřek se zesvětlí do jemně azurově tónovaného grafitu (`#182635`), vnější rámeček ztmavne do hluboké černé (`#05070A`) a zpod tlačítka prosvítá měkký azurový LED podsvit (`box-shadow: 0 0 18px rgba(0, 229, 255, 0.28)`). Žádná bílá výplň na hover.
- **LED Progress Bar s efektem prosvítání (Light Bleed):** Hladký horizontální pruh zapuštěný v tmavém kanálku (`#05070A`, 1px vnitřní rámeček). Aktivní část svítí azurovou (`#00E5FF`) s jasným středem a směrem ke 100 % přechází do elektrické máty (`#00FFA3`). Za aktuální hranicí procent se světlo přes poloprůhledný gradient jemně rozlévá do prázdné části kanálku (efekt LED pásku pod mléčným plexisklem).
- **User-Active Feel:** Plynulé přechody, jemné posuny karet při hoveru a decentní reakce okrajů karet na polohu kurzoru (radial spotlight na borderu).

---

## 2. Globální architektura, Hlavní stránka a Navigace
- **Hlavní stránka (`index.html`):** Čistě černobílé interaktivní Deep Space pozadí (`#06070A`) s několika vrstvami ostrých a jemně odstupňovaných čistě bílých hvězd (`#FFFFFF` s různou opacitou a velikostí, bez jakýchkoliv barevných mlhovin nebo barevného glow). Při pohybu myší se vrstvy plynule posouvají podle hloubky (`translate3d` + `lerp` vyhlazování v `requestAnimationFrame`). Obsahuje rozcestník do `01 // PROJECT TRACKER` a `02 // TOOLS` a přehled stavu účtu.
- **Levý systémový dock (Desktop):** Pevný panel vlevo s logem `SYNTH OS`, přepínači `01 // PROJECTS` (`projects.html`), `02 // TOOLS` (`tools.html`) a dole `SYS // ACCOUNT` (`account.html`). Na mobilu spodní navigační lišta.
- **Spodní telemetrická lišta:** Úzký 28px proužek dole v `JetBrains Mono`: vlevo `SYNTH_OS v2.0`, uprostřed stav databáze (`CLOUD: SYNCED` / `SYNCING...`), vpravo přezdívka uživatele a aktuální čas.
- **Modul 02: Tools (`tools.html`):** Všechny samostatné AI nástroje (Vision, Coder, Humanizer a další stávající utility) sjednocené jako široké horizontální karty naskládané pod sebou (rack-module layout): vlevo kód a název (`MOD_01 // VISION_ENGINE`), uprostřed jednořádkový popis, vpravo stavový štítek a tlačítko `LAUNCH`.

---

## 3. Project Hub (`projects.html`) a Cloudová synchronizace
- **Karta `+ Vytvořit projekt`:** První položka v responzivní mřížce se stejnými rozměry jako projektová karta, čárkovaný rámeček (`border-2 border-dashed`), ikona `+` a text `VYTVOŘIT PROJEKT`. Při hoveru se vyplní tmavě šedou barvou s lehkým azurovým LED podsvitem; kliknutí otevře modál pro vytvoření projektu.
- **Projektová karta:** Horní polovina v selektivním glassmorphismu (`bg-white/[0.04] backdrop-blur-md`) s náhledovou fotkou a integrovaným LED Progress Barem uvnitř horní hrany. Spodní polovina pevný tmavý panel (`#0D1015`) s názvem, procenty a menu (upravit / smazat). Pod spodní levou hranou karty barevné vysouvací štítky (`tags`), které se při najetí myší roztáhnou a zobrazí uppercase monospace název.
- **Firestore synchronizace:** Kompletní přesun projektů z `localStorage` do Firestore podkolekce `users/{uid}/projects/{projectId}` (včetně komprimovaných Base64 náhledových fotek).

---

## 4. Detail Projektu (`project-detail.html?id={projectId}`)
Horní přehledový panel (název, změna fotky, editovatelný kontext projektu, velký LED Progress Bar) + 4 záložky:

### 4.1 AI Roadmapa a výpočet postupu (Checkpoints)
- Kliknutím na horní LED Progress Bar se rozbalí/sbalí seznam checkpointů.
- Tlačítko **Navrhnout checkpointy pomocí AI** pošle název a kontext projektu do Gemini API a zobrazí návrhy milníků ve výběrovém rozhraní, kde si uživatel vybere, které přijme, případně je upraví nebo přidá vlastní.
- Procento dokončení projektu se počítá automaticky (`done / total * 100`) a ukládá do Firestore.

### 4.2 Tab 1: Kusovník (BOM — Bill of Materials)
- **Sloupce tabulky:**
  1. `Stav` (checklist vlevo: Mám / Nemám).
  2. `Název & Specifikace` (zjednodušený název + 1–2 slovná nutná specifikace, např. `ESP32-S3 | 16MB`; kliknutí na název otevře URL produktu v nové kartě).
  3. `Kusy` (počet ks).
  4. `Cena` (jednotková a celková řádková cena + souhrn pod tabulkou: Celkem / Zaplaceno / Zbývá).
  5. `Akce` (tlačítko pro ruční editaci položky a smazání).
- **AI Scraper přes URL:** Uživatel vloží odkaz z e-shopu -> zavolá vlastní Cloudflare Pages Function `/api/scrape` (obejde CORS a stáhne očištěný text stránky) -> Gemini API vytěží zjednodušený název, 1–2 slovnou specifikaci a cenu -> uživatel zadá počet kusů a uloží.

### 4.3 Tab 2: Blueprints & Soubory (Hybridní úložiště)
- **Malé soubory (obrázky/schémata):** Automatická komprese přes HTML5 Canvas (max šířka 1400px, kvalita ~0.75, pod 250 KB) a uložení jako Base64 do Firestore subkolekce `blueprints` (synchronizace napříč zařízeními + lightbox náhled).
- **Velké soubory (CAD modely, velká PDF):** Výběr mezi (A) externím odkazem na Google Drive / OneDrive / GitHub (uloženo ve Firestore) nebo (B) lokálním uložením do prohlížeče přes **IndexedDB** se štítkem `LOCAL ONLY`.

### 4.4 Tab 3: Skill Tree (Hybridní Mapa + Dashboard)
- Kombinace uzlové mapy a dashboardu: barevně odlišené větve podle oboru (Elektronika = Azurová, Mechanika/CAD = Máta, Firmware = Jantarová atd.), velikost uzlů podle důležitosti (`core` = velký, `important` = střední, `optional` = malý), propojené spojnicemi.
- Kliknutí otevře detail dovednosti se stavem (`Neumím` / `Učím se` / `Ovládám`) a poznámkami. Podpora AI vygenerování Skill Tree z popisu projektu + ruční úpravy.

### 4.5 Tab 4: Devlog & AI Mentor
- **Rozložení:** Asymetrický Split View — větší levá část (~65 %) pro chronologický Devlog, menší pravá část (~35 %) pro okno AI Mentora, s tlačítkem v hlavičce Mentora pro přepnutí na celoobrazovkový **Full Chat Log** a zpět.
- **Kontext a export:** Mentor automaticky dostává kontext projektu (popis, checkpointy, BOM, Skill Tree, poslední devlogy) a ukládá historii do Firestore. V Devlogu tlačítko **Vygenerovat README.md** přes AI a tlačítko pro export kompletní zálohy projektu (`.json` / `.md`).

---

## 5. Datový model (Firestore), Bezpečnost, Právní požadavky a Cloudflare Function
- **Firestore struktura:**
  - `users/{uid}` (`username`, `apiKey`, `updatedAt`)
  - `users/{uid}/projects/{projectId}` (`name`, `description`, `tags`, `coverImage`, `progress`, `checkpoints[]`, `bom[]`, `skillTree{branches, nodes}`, `createdAt`, `updatedAt`)
  - Subkolekce pod projektem (kvůli 1 MB limitu dokumentu): `blueprints/{itemId}`, `devlogs/{logId}`, `mentorChat/{msgId}`.
- **Bezpečnost Firestore (`firestore.rules`):** Produkční pravidlo `allow read, write: if request.auth != null && request.auth.uid == userId;` pro cestu `/users/{userId}/{document=**}` se striktním zákazem přístupu mimo vlastní data uživatele.
- **XSS ochrana (všechny fáze):** Veškerá uživatelská data (názvy projektů, popisy, štítky, položky kusovníku, devlog i AI výstupy) musí být vykreslována bezpečně přes `textContent` / DOM API — zákaz vkládání neověřeného vstupu do surového `innerHTML`. Pro renderování Markdownu ve Fázi 3–4 použít sanitizaci přes **DOMPurify**.
- **GDPR & Právní požadavky (`account.html`, `legal.html`):**
  - V `account.html` funkce **Smazat účet a cloudová data** (s vlastním SYNTH OS potvrzovacím dialogem a re-autentizací), která smaže dokument uživatele včetně všech projektů a podkolekcí ve Firestore a následně odstraní účet ve Firebase Auth.
  - Stránka `legal.html` v designu SYNTH OS obsahující Zásady ochrany osobních údajů (přehled ukládaných dat ve Firebase Auth/Firestore, nulové reklamní či analytické trackery/cookies, žádné předávání dat třetím stranám) a Podmínky použití & Vyloučení odpovědnosti (SYNTH OS je podpůrný nástroj; AI výstupy mohou obsahovat chyby; za bezpečnost reálného zapojení a správu vlastního Gemini API klíče odpovídá uživatel). Diskrétní odkaz na `legal.html` v `account.html`, `login.html` a spodní telemetrické liště.
- **Bezpečnostní hlavičky (`_headers`, Fáze 3):** Cloudflare Pages soubor `_headers` v kořeni repozitáře s hlavičkami `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`.
- **Cloudflare Pages Function (`/functions/api/scrape.js`, Fáze 3):** POST endpoint přijímající `{ "url": "..." }`, povoluje výhradně veřejné `https://` adresy se zablokováním lokálních/privátních IP rozsahů (SSRF ochrana) a 5s timeoutem; stáhne HTML na serveru, odstraní skripty/styly a vrátí čistý text (~8 000 znaků + `<title>`) pro zpracování v Gemini API.

---

## 6. Fázování implementace (postupuj striktně po fázích)
- **Fáze 1 — Design Systém & Shell:** `css/synth-os.css`, sdílený `js/shell.js` (levý dock + spodní telemetrická lišta), rebrand textů na SYNTH OS, nová `index.html` s černobílou Deep Space paralaxou a `tools.html` se stacked kartami.
- **Fáze 2 — Firestore, Project Hub, GDPR & Legal:** Centrální `js/firebase-client.js`, `js/image-utils.js`, `firestore.rules`, migrace projektů z `localStorage` do Firestore, projektové karty s LED light-bleed barem, selektivním glass vrchem, vysouvacími tagy a CRUD operacemi (bezpečně bez XSS přes DOM API), GDPR smazání účtu a cloudových dat v `account.html` a právní stránka `legal.html` s odkazy v `account.html`, `login.html` a telemetrické liště.
- **Fáze 3 — Detail, Roadmap, BOM & Bezpečnostní vrstva:** `project-detail.html`, AI návrh checkpointů s uživatelským výběrem, automatický přepočet %, BOM tabulka + `/functions/api/scrape.js` (SSRF ochrana + 5s timeout) + AI extrakce ceny + Cloudflare `_headers`.
- **Fáze 4 — Blueprints, Skill Tree & Devlog:** Hybridní Blueprints (komprimované Base64 + Drive odkazy + IndexedDB), hybridní mapa/dashboard Skill Tree, split Devlog (Markdown sanitizovaný přes DOMPurify) + rozbalovací Full Chat Mentor + generování `README.md`.

## UI Polish (v2.0.1)

- **Project tab bar:** 58px tabs with two absolutely-positioned sliders (hover `rgba(255,255,255,0.04)`, active slider with themed pure-CSS background: KUSOVNÍK cyan hatch + ruler ticks, BLUEPRINTS azure double grid, SKILL TREE emerald PCB nodes, DEVLOG & MENTOR violet CRT scanlines). Positions are recomputed on click, resize, font load and when the workspace becomes visible.
- **Muted LED buttons:** `.synth-btn` surfaces stay dark (`#0f131a`), accent color only on text, icon, 1px border and a narrow glow (`0 0 8px`, alpha 0.12 at rest, 0.18 on hover).
- **Gemini API badge:** no LED dot; monospace state word `ACTIVE` / `OFFLINE` / `WORKING` (pulse) / `ERROR`, driven by `synth:gemini` window events from `js/gemini-client.js` and `script.js`.
- **BOM `Stav` column:** styled checkbox only, no `MÁM`/`NEMÁM` text.

## AI Modules & Deep Skill Tree (v2.0.2)

- **Unified Gemini API Client (`js/gemini-client.js`):** Single `executeWithFallbackAndRetry` core shared across AI Mentor, Milestone Generator, BOM Scraper, Skill Tree, and README Generator (`v1beta`, `gemini-2.5-flash` -> `gemini-3-flash-preview`), max 2 retries (`1.5s`, `3s`) strictly for HTTP `429`/`503`, `parseGeminiJson` markdown-fence stripper, full `console.error` diagnostics, truthful user-facing errors, and `WORKING` / `ACTIVE` / `ERROR` badge tracking across the entire JSON request lifecycle.
- **Deep Technical Skill Tree (`js/project-skilltree.js`, `js/firebase-client.js`):** Focuses strictly on real technical skills (never tasks/milestones) organized in discipline branches with 3 progression tiers (`basic`, `intermediate`, `advanced`) and prerequisite links (`parentId`). Clicking any node opens a SYNTH OS Skill Detail modal with project application, learning guide & common pitfalls, verified anti-404 resource links (official root docs or targeted search URLs), instant `MASTERED` toggle persisted to Firestore, per-node AI enrichment, and automatic legacy-tree upgrade banner (zero changes required to `firestore.rules`).

## Firebase Authentication: Google OAuth, Password Reset & Security Settings (v2.0.3)

- **Google Sign-In (`login.html`, `js/firebase-client.js`):** `GoogleAuthProvider` + `signInWithPopup(auth, provider)`, automatic first-login Firestore profile initialization (`users/{uid}` + `SYNTH_USERNAME`), clean Czech toast/error handling (`auth/popup-closed-by-user`, `auth/popup-blocked`, `auth/account-exists-with-different-credential`, etc.).
- **Password Reset (`login.html`, `account.html`):** HUD modal with email pre-fill calling `sendPasswordResetEmail(auth, email)` and non-enumerating Czech confirmation.
- **Account Security (`account.html`, `js/firebase-client.js`):** Dynamic provider badge (`EMAIL / HESLO`, `GOOGLE OAUTH`, `GOOGLE + EMAIL`), Google-managed info card for Google-only accounts (plus Google popup re-authentication for GDPR purge), and `verifyBeforeUpdateEmail` + `updatePassword` with mandatory `reauthenticateWithCredential` for password accounts.
