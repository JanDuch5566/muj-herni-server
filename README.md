# Server ligy tůní

Malý server pro záložku **Liga** v deníku. Běží na Renderu a pamatuje si řádky v MongoDB Atlas, obojí zdarma. Zároveň odpovídá na staré adresy, takže na stejném serveru dál funguje i Procrastination Fire.

Hra ve vydané verzi hledá server na `https://muj-herni-server.onrender.com/`. Když nahraješ tyto soubory do stejné služby, adresa zůstane a APK není potřeba měnit.

## 1. Databáze (MongoDB Atlas)

Pokud už databázi z minula máš, přeskoč na krok 4 a zkontroluj jen bod 3.

1. Přihlas se na <https://cloud.mongodb.com>, založ projekt a v něm cluster **Free** (dříve M0).
2. Vytvoř databázového uživatele. Heslo nech vygenerovat a ulož si ho. Kdybys ho vymýšlel, drž se písmen a číslic, jiné znaky by se v adrese musely přepisovat. Uživatel potřebuje právo číst a zapisovat (*Read and write to any database*).
3. V **Network Access** (seznam povolených IP adres) přidej `0.0.0.0/0`, tedy přístup odkudkoli. Bezplatná služba na Renderu nemá vlastní stálou adresu, proto to jinak nejde. Databázi pak chrání jen heslo, takže musí být silné a nesmí se nikde objevit.
4. U clusteru klepni na **Connect**, vyber **Drivers** a zkopíruj adresu. Vypadá takto:

   ```
   mongodb+srv://uzivatel:<db_password>@cluster0.xxxxx.mongodb.net/?retryWrites=true&w=majority
   ```

   Místo `<db_password>` i se závorkami vlož heslo.

Názvy v Atlasu se občas mění, smysl kroků ne.

## 2. Soubory

Otevři na GitHubu repozitář, ze kterého Render staví `muj-herni-server`. Najdi v něm složku se starým `server.js` a nahraj do ní (*Add file › Upload files*) těchto šest souborů:

`package.json`, `package-lock.json`, `server.js`, `league.js`, `legacy.js`, `store.js`

Staré soubory se stejným jménem se přepíšou. Složku `node_modules` nenahrávej.

## 3. Render

1. Na <https://dashboard.render.com> otevři službu `muj-herni-server`.
2. V **Environment** přidej nebo oprav proměnné a ulož je volbou *Save, rebuild, and deploy*:

   | Proměnná | Hodnota |
   |---|---|
   | `MONGODB_URI` | adresa z Atlasu i s heslem |
   | `ADMIN_TOKEN` | vlastní tajné heslo, aspoň 16 znaků |

3. V **Settings** zkontroluj Build Command `npm install` a Start Command `npm start`. Jako Health Check Path můžeš zadat `/status`.

Hodnoty proměnných patří jen do Renderu. Nikdy je nedávej do repozitáře ani do hry.

### Úplně nová služba

Kdyby stará služba už neexistovala: *New › Web Service*, vyber repozitář, příkazy jako výše, plán **Free**, proměnné přidej v části *Advanced*. Nová služba dostane jinou adresu a ta se musí přepsat v `app/build.gradle.kts` (`LEADERBOARD_URL` ve verzi `release`), pak znovu sestavit APK.

## 4. Kontrola

Otevři <https://muj-herni-server.onrender.com/status>. Správně je tam `"db":"mongodb"`.

| `db` | Co to znamená |
|---|---|
| `mongodb` | Hotovo. |
| `connecting` | K databázi se zatím nedostal. Důvod je vedle v `problem`. Zkouší to dál sám, po opravě v Atlasu není potřeba nic restartovat. |
| `memory` | Chybí `MONGODB_URI`. Liga funguje, ale po každém uspání všechno zapomene. |

Když v odpovědi chybí `players`, běží ještě stará verze serveru.

## Co čekat od bezplatných služeb

- Render službu po 15 minutách bez návštěvy uspí a probuzení trvá asi minutu. Hra na to čeká a píše, že si server zdříml. ([Render: Free](https://render.com/docs/free))
- Atlas pozastaví databázi po 30 dnech bez jediného připojení. Obnovíš ji tlačítkem v Atlasu. ([Atlas: Free cluster](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/))

## Jak to funguje

- Hráč se přidá jen výslovně. Odesílá se jméno, tajný klíč, celkový čas, Soly celkem a počet ostrůvků. Nikdy to, které aplikace používá.
- Tajný klíč se neukládá ani nikomu neposílá. Řádek je uložený pod otiskem klíče, takže ho cizí hráč nepřepíše.
- Jméno patří jednomu hráči bez ohledu na velikost písmen. Kdo odejde, je smazaný hned; kdo se 30 dní neozve, zmizí sám.
- Hra běží v telefonu hráče, takže odhodlaného podvodníka server nepozná. Ořeže jen nemožné hodnoty: víc času, než kolik hra existuje, a Soly, které by se za ten čas nedaly získat.

Smazání nevhodného jména (`id` je v odpovědi `/api/v2/league`):

```
curl -X DELETE -H "x-admin-token: TVŮJ_TOKEN" https://muj-herni-server.onrender.com/api/v2/admin/league/ID
```

## Vývoj

```
npm install
npm test
MONGODB_TEST_URI=mongodb://127.0.0.1:27017 npm test   # totéž i proti skutečné databázi
PORT=8093 npm start                                    # bez databáze, vše jen v paměti
```

Vývojová verze hry se připojí přes `./gradlew :app:assembleDebug -PleaderboardUrl=http://10.0.2.2:8093/`.

`legacy.js` drží staré adresy `/api/v1`. Až Procrastination Fire nikdo nebude hrát, smaž ho i s jeho řádkem v `server.js`.
