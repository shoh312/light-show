# Telefon yorug'lik shousi

Zaldagi 100–300 ta telefon brauzer orqali ulanadi va operator buyrug'i bilan bir vaqtda rang, effekt, sanoq yoki logotip ko'rsatadi. Android telefonlarda fonar ham yonadi. Ilova o'rnatilmaydi.

| Sahifa | Kim uchun |
|---|---|
| `/` | Ishtirokchi telefoni |
| `/screen` | Proyektor: QR kod, hisoblagich, sanoq, final |
| `/admin` | Boshqaruv paneli (parol bilan) |

## O'rnatish

Node.js 20.12 yoki yangirog'i kerak.

```
npm install
npm start
```

Konsolda manzillar chiqadi. Doimiy parol uchun `.env.example` dan nusxa olib, nomini `.env` qiling va `ADMIN_PASSWORD` ni yozing. `.env` bo'lmasa, server har safar yangi tasodifiy parol yaratib, konsolga chiqaradi.

### config.json

| Maydon | Ma'nosi |
|---|---|
| `eventName` | Tadbir nomi |
| `publicUrl` | QR koddagi manzil, masalan `https://show.example.uz`. Bo'sh bo'lsa avtomatik aniqlanadi |
| `port` | Port (`.env` dagi `PORT` ustun turadi) |
| `leadMs` | Buyruq necha ms keyin bajariladi (50–450, odatda 300) |
| `logo` | Logotip. Faylni `public/assets/` ga qo'yib, `/assets/fayl.png` deb yozing |
| `finalText` | Finaldagi matn |
| `zones` | Zal sektorlari, **sahnadan orqaga qarab** tartibda |
| `presetColors` | Tayyor ranglar, 1–9 klavishlari shu tartibda |

**Wi-Fi QR kodi:** `.env` ga `WIFI_SSID=...` va `WIFI_PASSWORD=...` yozilsa, katta ekranda ikkita QR chiqadi: avval Wi-Fi'ga ulanish, keyin saytni ochish. Parol git'ga tushmasligi uchun u `config.json` da emas, `.env` da turadi.

O'zgartirgandan keyin serverni qayta ishga tushiring. Admin paneldan yuklangan rasm faqat xotirada turadi va server qayta ishga tushsa yo'qoladi. Doimiy logotipni `config.json` da ko'rsating.

## Qaysi rejim?

| | LAN (HTTP) | HTTPS |
|---|---|---|
| Internet | Kerak emas | Kerak |
| Ekran effektlari | Ishlaydi | Ishlaydi |
| Android fonari | **Ishlamaydi** | Ishlaydi |
| Ekran o'chib qolmasligi (Wake Lock) | **Ishlamaydi** | Ishlaydi |

Brauzerlar kamera/fonar va Wake Lock'ni faqat HTTPS'da ochadi. LAN rejimida telefon ekrani 30–60 soniyadan keyin o'chishi mumkin, ishtirokchilar avtomatik qulflashni uzaytirishi kerak bo'ladi (sahifa buni eslatadi). **Imkon bo'lsa HTTPS rejimini tanlang.**

### a) LAN rejimi

1. Noutbukni routerga kabel bilan ulang va unga routerda doimiy IP bering.
2. `npm start`. Konsolda "QR kodda" deb belgilangan manzil router bergan IP ekanini tekshiring. Boshqa adapter tanlangan bo'lsa, `publicUrl` ga to'g'risini yozing: `http://192.168.1.10:3000`.
3. Windows'da portni oching (PowerShell, administrator):
   ```
   New-NetFirewallRule -DisplayName "Light show" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow
   ```
4. Routerda "AP isolation" / "Client isolation" o'chiq bo'lsin, DHCP diapazoni kamida 350 manzil bersin (oddiy `/24` tarmoqda 254 tagacha, `/23` qiling).

**Oddiy uy routeri 300 telefonni ko'tarmaydi.** Odatda u 30–60 ta qurilmadan keyin qiynaladi. Bir nechta professional Wi-Fi nuqtasi (har biriga 60–100 telefon) kerak.

Internetsiz Wi-Fi'da telefon "internet yo'q" deb ogohlantiradi va mobil internetga o'tib ketishi mumkin. Ishtirokchi "Ulanib qolish" ni tanlashi kerak.

### b) HTTPS rejimi: VPS + domen

Ubuntu VPS kerak, domenning A yozuvi uning IP manziliga qaragan bo'lsin. Birinchi marta:

```
git clone https://github.com/shoh312/light-show.git
cd light-show
sudo bash start.sh
```

`start.sh` Node.js, systemd xizmati, nginx va Let's Encrypt sertifikatini o'zi sozlaydi, oxirida manzillar va admin parolini chiqaradi. Standart domen `v.rahnamo.tj`, boshqasi uchun: `sudo DOMAIN=show.example.uz bash start.sh`.

Yangilash: `git pull && sudo bash start.sh`. Parol saqlanib qoladi. Bu paytda telefonlar 5–10 soniyaga uziladi, shou vaqtida yangilamang.

Dastur `/opt/light-show` da ishlaydi, parol `/opt/light-show/.env` da. `config.json` ni klon qilingan papkada o'zgartirib, `start.sh` ni qayta bajaring. Serverdagi boshqa saytlar sozlamasiga tegilmaydi, faqat umumiy `nginx.conf` da `worker_connections` 4096 ga ko'tariladi (eski nusxasi yonida qoladi).

### c) HTTPS rejimi: Cloudflare Tunnel

Server noutbukda qoladi, HTTPS manzilni Cloudflare beradi. Cloudflare'ga ulangan domen kerak:

```
cloudflared tunnel login
cloudflared tunnel create light-show
cloudflared tunnel route dns light-show show.example.uz
cloudflared tunnel run --url http://localhost:3000 light-show
```

`publicUrl` ga `https://show.example.uz` yozing. `cloudflared tunnel --url ...` beradigan vaqtinchalik `trycloudflare.com` manzili faqat sinov uchun: u bir vaqtda 200 tadan ortiq so'rovni o'tkazmaydi, 300 telefonga yetmaydi.

### d) Internetsiz zal: lokal HTTPS + lokal DNS (Windows)

Joyda internet bo'lmasa ham HTTPS, fonar va Wake Lock ishlaydi. VPS'dagi haqiqiy sertifikat shu kompyuterga ko'chiriladi, kompyuterdagi kichik DNS server esa `v.rahnamo.tj` ni kompyuterning o'ziga yo'naltiradi.

**Internet bor joyda, oldindan** (tadbirdan 1–7 kun oldin):

1. `npm install`
2. `local.cmd cert` — sertifikatni VPS'dan oladi. SSH foydalanuvchi boshqa bo'lsa: `local.cmd cert foydalanuvchi@v.rahnamo.tj`, port 22 bo'lmasa oxiriga portni qo'shing: `local.cmd cert root@v.rahnamo.tj 2222` (foydalanuvchi `/etc/letsencrypt` ni o'qiy olishi kerak). `certs/` papkasini hech kimga bermang va git'ga qo'shmang.

**Zalda:**

1. Kompyuterni routerga kabel bilan ulang, routerda unga doimiy IP bering.
2. `local.cmd` ni ikki marta bosing. Birinchi safar firewall uchun administrator ruxsati so'raladi. IP noto'g'ri tanlansa: `local.cmd 192.168.1.10`.
3. Router sozlamasida **DHCP > DNS server** ga konsolda chiqqan IP'ni yozing, ikkinchi DNS bo'sh qolsin. Keyin telefonlarni Wi-Fi'ga qayta ulang.
4. Kompyuterda `http://localhost:3000/admin` va `http://localhost:3000/screen` ni oching. Admin paroli konsolda chiqadi.

DNS o'zgarishini faqat tadbir routerida qiling: bu tarmoqda boshqa saytlar ochilmaydi. Uyda sinash uchun routerga tegmay, bitta telefonning Wi-Fi sozlamasida DNS'ni qo'lda kompyuter IP'siga o'zgartiring.

Ishtirokchilarga ayting: **mobil internetni o'chirsin** (aks holda telefon VPS'dagi saytga tushib, buyruqlarni olmaydi), "Wi-Fi'da internet yo'q" desa, ulanib qolsin, Android'da "Shaxsiy DNS" qo'lda yozilgan bo'lsa, o'chirsin.

## Boshqaruv

| Klavish | Amal |
|---|---|
| `Space` | Ssenariydagi keyingi qadam |
| `Esc` | STOP: ekran, fonar va ovoz darhol o'chadi |
| `1`–`9` | Tayyor ranglar |

- **Asosiy rang** puls, strobe, BPM, to'lqin va uchqunga ham ta'sir qiladi. Tayyor rang tugmasi rangni darhol yoqadi.
- **Ekranlarni o'chirish** faqat ekranni qoraytiradi, fonar alohida boshqariladi. **STOP** hammasini o'chiradi.
- **Ovoz** ham alohida boshqariladi: zarba (BPM), jiringlash, portlash, sirena, sanoq signali yoki yuklangan musiqa (4 MB gacha). Telefonlar karnayi har xil kechikadi va ovoz zal bo'ylab sekin tarqaladi, shuning uchun qisqa signallar yaxshi eshitiladi, musiqada esa aks-sado bo'ladi. Asosiy musiqani zal karnaylaridan bering. Yuklangan musiqa server qayta ishga tushsa yo'qoladi.
- **Odam brauzerdan chiqsa:** telefon yashirilgan sahifaning ekranini va fonarini o'chiradi, buni hech bir sayt chetlab o'ta olmaydi. Yuklangan musiqa esa fonda ham, ekran qulflanganda ham davom etadi (qisqa signallar to'xtaydi). Qaytganda hammasi o'zi tiklanadi, kerak bo'lsa ekranda "teging" degan yozuv chiqadi. Odamlarga brauzerni yopmaslikni ayting.
- **Ssenariy**: effektni sozlab "+ Ssenariy" ni bosing. Har bir qadamga fonar va ovoz buyrug'ini qo'shish mumkin. Ro'yxat shu brauzerda saqlanadi, "Saqlash" uni JSON fayl qilib beradi. Namuna: `examples/ssenariy.json`.
- Ssenariy oxirida `Space` avval boshiga qaytaradi, keyingi bosishda qaytadan boshlanadi.
- Panel tepasidagi katakchalar har bir zona hozir nima ko'rsatayotganini jonli ko'rsatadi.

## Xavfsizlik: miltillash

Strobe, BPM va fonar soniyasiga 3 martadan tez miltillamaydi (BPM eng ko'pi 180). Bu chegara serverda ham, telefonda ham bor va testlar bilan tekshiriladi. Shunga qaramay tadbir boshida miltillovchi yorug'lik bo'lishini e'lon qiling. Rang klavishlarini qo'lda ketma-ket tez bosish bu chegaraga kirmaydi, bunday qilmang.

## Yuklama testi

Server ishlab turganda, boshqa terminalda:

```
npm run loadtest
npm run loadtest -- --url https://show.example.uz --clients 300 --rounds 20
```

300 ta soxta telefon ulanadi (har birining soati ataylab noto'g'ri) va yetib borish vaqti, bajarilish vaqti hamda telefonlar orasidagi farq o'lchanadi. Parol `.env` dan olinadi yoki `--password` bilan beriladi. Test haqiqiy buyruqlar yuboradi, shuning uchun shou paytida ishga tushirmang. U server va tarmoq yo'lini tekshiradi, zaldagi Wi-Fi sig'imini emas.

Mantiq testlari: `npm test`.

## Tadbir kuni

**Bir kun oldin**
- [ ] `config.json`: tadbir nomi, zonalar, logotip, `publicUrl`
- [ ] `.env`: kuchli parol
- [ ] Yuklama testi haqiqiy manzil bilan o'tdi
- [ ] Kamida bitta iPhone (Safari) va ikki xil Android (Chrome) bilan sinaldi: rang, fonar, sanoq, logotip
- [ ] Ssenariy tuzildi va JSON fayl sifatida saqlab qo'yildi

**Zalda, 1–2 soat oldin**
- [ ] Noutbuk quvvatga ulangan, uyqu rejimi o'chirilgan
- [ ] `/screen` proyektorda to'liq ekranda (`F11`), QR kod eng orqa qatordan skanerlanadi
- [ ] `/admin` ochiq, "Aloqa bor" yozuvi ko'rinadi
- [ ] Zalning har bir burchagidan telefon ulanadi
- [ ] Telefon Wi-Fi'sini o'chirib yoqing: o'zi qaytib qo'shilishi kerak
- [ ] `Esc` (STOP) ishlaydi

**Boshlashdan oldin e'lon qiling**
- [ ] Miltillovchi yorug'lik bo'ladi, sezgir odamlar qatnashmasin
- [ ] Yorqinlik va ovoz maksimal, jimlik rejimi o'chiq, quvvat tejash rejimi o'chiq
- [ ] O'z sektoringizni to'g'ri tanlang
- [ ] Android'da kamera so'raladi: bu faqat fonar uchun, tasvir yozilmaydi va yuborilmaydi

**Muammo bo'lsa**

| Holat | Yechim |
|---|---|
| Sahifa ochilmayapti (LAN) | Firewall, AP isolation, telefon mobil internetga o'tib ketgan |
| Fonar yonmayapti | HTTPS emas, kameraga ruxsat berilmagan yoki iPhone (u faqat ekran bilan qatnashadi) |
| Ekran o'chib qolyapti | HTTP rejimida Wake Lock yo'q, avtomatik qulflashni uzaytiring |
| To'lqin noto'g'ri tartibda | `zones` sahnadan orqaga tartibda emas yoki odamlar boshqa sektorni tanlagan |
| Server qayta ishga tushdi | Telefonlar o'zi qaytadi, joriy effektni qayta yuboring |

## Kod tuzilmasi

```
start.sh                   VPS'ga o'rnatish va yangilash
server/index.js            HTTP sahifalar, API, Socket.IO
server/show.js             Shou holati va ishtirokchilar hisobi
server/commands.js         Buyruqlarni tekshirish va chegaralash
server/auth.js             Admin paroli
server/config.js           config.json, .env, LAN manzillar
public/shared/effects.js   Effektlar: vaqt -> rang (sof funksiyalar)
public/shared/sync.js      Umumiy soat va buyruqlar navbati
public/shared/stage.js     Kadrni ekranga chizish
public/index.html, app.js, torch.js, sound.js   Ishtirokchi
public/screen.*            Katta ekran
public/admin.*             Boshqaruv paneli
scripts/loadtest.js        Yuklama testi
scripts/local.js           Internetsiz zal: HTTPS + DNS (local.cmd, local.ps1, local-dns.js)
test/                      Mantiq testlari
```

**Sinxronizatsiya.** Telefon ulanganda serverdan 9 marta vaqt so'raydi, eng tez kelgan javoblarning medianasidan soat farqini topadi va buni har 20–30 soniyada yangilaydi. Server buyruqqa `at = hozir + leadMs` vaqtini qo'yadi, telefonlar uni aynan shu paytda bajaradi. Har bir kadr `(effekt, umumiy vaqt, zona)` dan hisoblanadi, shuning uchun telefonlar bir-biridan uzoqlashmaydi va kechikib qo'shilgan telefon joriy effektni darhol ko'rsatadi. STOP bu kutishdan mustasno, u kelgan zahoti bajariladi.
