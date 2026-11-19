# Aqara Koti Dashboard

Paikallinen Windows-tietokoneella pyörivä suomenkielinen kotiautomaation ohjauspaneeli **Aqara Hub M1S** -järjestelmälle, lämpötila-, kosteus-, ilmanpaine- ja vesivuotoantureille sekä etäohjattaville pistorasioille.

Sovellus toimii suoraan **Node.js (v22+/v26)** -ympäristöllä ja sen sisäänrakennetulla SQLite-tietokannalla (`node:sqlite`), joten erillisiä `npm install` -paketteja tai Python-asennuksia ei tarvita.

---

## Ominaisuudet

- **Suora yhteys Aqara Cloud API v3.0:aan (Eurooppa `open-ger.aqara.com`)**: Hakee automaattisesti hubin, Zigbee-anturit ja etäohjattavat pistorasiat sekä päivittää mittaukset taustalla 60 sekunnin välein.
- **Huonekohtaiset anturikortit**: Lämpötila (`°C`), ilmankosteus (`%`), ilmanpaine (`hPa`), 24 tunnin min/max-arvot, paristovaraus sekä erikoiskortit vesivuotoantureille ja painikkeille.
- **Tyhjän pariston / offline-anturin tunnistus**: Offline-tilassa olevat anturit näytetään selkeällä varoituskortilla (`0 % / Paristo loppu`) eivätkä ne vääristä sisälämpötilojen keskiarvoa.
- **Etäohjattavan pistorasian hallinta**: Päälle/pois-ohjaus suoraan ruudulta sekä sähkönkulutustiedot (`W` ja `kWh`).
- **Historiakaaviot (24 tuntia / 7 päivää)**: Paikallinen SQLite-tietokanta (`dashboard.db`) tallentaa aikasarjatiedot interaktiivisia lämpötila- ja kosteuskäyriä varten.
- **Hälytysrajat ja laitteiden muokkaus**: Asetettavat lämpötila-, kosteus- ja paristorajat sekä mahdollisuus nimetä tai lisätä laitteita käsin *Hallitse laitteita* -näkymästä.
- **Demotila**: Toimii tarvittaessa myös ilman pilviyhteyttä sisäänrakennetulla esimerkkikodilla.

---

## Pikakäynnistys

### Helpoin tapa (Windows)
- **Käynnistä:** Tuplaklikkaa `start_dashboard.bat` (tai työpöydän *Aqara Koti Dashboard* -pikakuvaketta). Se käynnistää taustapalvelimen porttiin `8080` ja avaa dashboardin omaan sovellusikkunaan.
- **Sammuta:** Tuplaklikkaa `stop_dashboard.bat`.

### Komentoriviltä
```powershell
npm start   # Käynnistää palvelimen osoitteessa http://localhost:8080
npm test    # Ajaa automatisoidut yksikkö- ja API-testit
```

---

## Tiedostorakenne

| Tiedosto | Kuvaus |
| :--- | :--- |
| `server.js` | Paikallinen HTTP- ja REST-palvelin (`http://localhost:8080`) ja taustapollaus |
| `aqara_client.js` | Aqara Open Platform v3.0 -client (allekirjoitukset, tokenit, laitehaku, pistorasian ohjaus) |
| `storage.js` | SQLite-tallennus (`node:sqlite`), hälytysrajat, historia ja demogeneraattori |
| `static/` | Käyttöliittymä (`index.html`, `styles.css`, `app.js`) |
| `test_aqara_dashboard.js` | Automatisoidut yksikkö- ja REST API -testit |
| `start_dashboard.bat` / `stop_dashboard.bat` | Palvelimen käynnistys- ja sammutusskriptit Windowsille |
| `dashboard.db` | Paikallinen SQLite-tietokanta (sisältää API-tunnukset — suojattu `.gitignore`-tiedostolla) |

---

## Tietoturva & `.gitignore`

Tiedosto `.gitignore` estää `dashboard.db`-tietokannan (jossa Aqara API -avaimesi ja tokenisi säilytetään paikallisesti) päätymisen Git-versiohallintaan. Älä poista `dashboard.db`:tä `.gitignore`-listalta, jos jaat koodia tai työnnät projektin GitHubiin.
