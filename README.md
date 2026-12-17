# Bot WhatsApp Pengingat Tugas (v4.0)



Bot WhatsApp ringan untuk mencatat tugas, membuat checklist, menyimpan link pengumpulan, dan mengirim pengingat otomatis ke grup WhatsApp. Dirancang agar hemat sumber daya untuk dijalankan 24/7 di perangkat STB (Armbian / CasaOS) menggunakan Node.js v22, Baileys, PM2, dan Google Sheets sebagai database gratis.



## Fitur Utama



* Parser Tanggal Bahasa Indonesia: Mendukung format hari ini, besok, lusa, nama hari (senin-minggu), singkatan bulan (20 des 15:00), tanggal lengkap (selasa 12 desember 2026 14:00), dan format angka (20/12).

* Hitung Mundur (Countdown): Menampilkan sisa waktu dan status prioritas otomatis (terlambat/mendesak, dekat, aman).

* Command Singkat: Pengetikan lebih cepat di HP (!t, !l, !d, !e, !s, !h, !m).

* Selesai & Hapus Massal: Mendukung banyak ID sekaligus (contoh: !s 1 2 3 atau !h 4 5).

* Link Pengumpulan: Menyimpan URL Google Drive, Classroom, atau form pengumpulan di kolom terpisah.

* Multi-Grup (GroupID): Satu bot dan satu spreadsheet dapat melayani banyak grup atau chat pribadi tanpa data tertukar.

* Pengingat Otomatis: Pengingat harian pukul 07:00 WIB dan pengingat H-1 jam sebelum deadline.

* Tampilan Mobile-Friendly: Format teks ringkas tanpa garis pemisah panjang agar rapi di layar ponsel.



## Teknologi



* Runtime: Node.js v22 LTS (ESM)

* WhatsApp API: @whiskeysockets/baileys

* Scheduler: node-cron

* Logger & QR: pino, qrcode-terminal

* Process Manager: PM2

* Database: Google Sheets + Google Apps Script Web App



## Daftar Perintah



| Perintah | Fungsi | Contoh |

| --- | --- | --- |

| !m / !menu / !help | Menampilkan menu bantuan | !m |

| !t / !tambah | Tambah tugas baru (deadline & link opsional) | !t Makalah PBO | besok 15:00 | https://drive.google.com/... |

| !l / !list | Lihat semua tugas belum selesai | !l |

| !today | Filter tugas deadline hari ini | !today |

| !besok | Filter tugas deadline besok | !besok |

| !d / !detail | Lihat detail tugas dan link kumpul | !d 1 |

| !e / !edit | Edit tugas, deadline, atau link | !e 1 | Makalah Revisi | rabu 23:59 |

| !s / !selesai | Tandai satu atau banyak tugas selesai | !s 1 atau !s 1 2 3 |

| !h / !hapus | Hapus satu atau banyak tugas | !h 1 atau !h 1 2 |



## Cara Instalasi



### 1. Setup Google Sheets & Apps Script



1. Buat Google Spreadsheet baru.

2. Pada baris 1 (header), isi kolom A sampai F:

   ID | Tugas | Deadline | Status | GroupID | Link

3. Buka Extensions -> Apps Script, lalu tempel kode endpoint doPost dan doGet.

4. Klik Deploy -> New deployment, pilih tipe Web app:

   * Execute as: Me

   * Who has access: Anyone

5. Salin URL Web App yang dihasilkan.



Catatan: Setiap kali mengubah kode Apps Script, klik Deploy -> Manage deployments -> Edit -> Version: New version -> Deploy.



### 2. Instalasi Project



git clone https://github.com/hendikaaw/Bot-WhatsApp/tree/main

cd wa-bot-tugas

npm install



Jika instalasi dari awal tanpa package.json:



mkdir -p wa-bot-tugas && cd wa-bot-tugas

npm init -y

npm pkg set type="module"

npm install @whiskeysockets/baileys qrcode-terminal pino node-cron



### 3. Konfigurasi



Buka index.js dan ubah SHEET_URL dengan URL Web App Google Apps Script Anda:



const SHEET_URL = 'https://script.google.com/macros/s/XXXXXXXXX/exec';

const TIMEZONE = 'Asia/Jakarta';



### 4. Autentikasi QR Code & Menjalankan dengan PM2



Jalankan bot pertama kali untuk scan QR Code WhatsApp:



node index.js



Setelah bot terhubung, hentikan dengan Ctrl + C, lalu jalankan di background menggunakan PM2:



sudo npm install -g pm2

pm2 start index.js --name wa-bot-tugas

pm2 save

pm2 startup



## Pemeliharaan & Troubleshooting



Cek log bot:

pm2 logs wa-bot-tugas



Restart bot setelah edit kode:

pm2 restart wa-bot-tugas



Error 428: Precondition Required / Connection Closed:

Pastikan tidak ada dua proses bot yang berjalan bersamaan (jangan jalankan node index.js manual saat PM2 berstatus online). Jika sesi korup, reset folder session:



pm2 stop wa-bot-tugas

rm -rf ./session

pm2 restart wa-bot-tugas

pm2 logs wa-bot-tugas



Tips STB (penyimpanan terbatas):

Arahkan folder project dan cache npm ke penyimpanan eksternal (misal /media/devmon/):



npm config set cache /media/devmon/npm-cache --global



## Lisensi



Bebas digunakan dan dimodifikasi untuk kebutuhan pribadi, kelas, maupun tim.
