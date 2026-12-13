/**
 * ============================================================================
 *  Penerima pendaftaran web — Penelitian Cybersickness VR
 *  Muh Hafid Alkarim · Magister Teknik Biomedis, Sekolah Pascasarjana UGM
 *  EC No. 1.353/VIII/HREC/2026
 * ============================================================================
 *  Pasang di dalam Google Sheet (Extensions → Apps Script), jalankan setup(),
 *  lalu Deploy → New deployment → Web app (Execute as: Me · Access: Anyone).
 *  Langkah lengkap ada di tab "Petunjuk".
 *
 *  Prinsip:
 *   - Server TIDAK percaya klien: semua isian divalidasi ulang; BMI, kelompok BMI,
 *     status, ID dihitung di sini.
 *   - Jawaban yang membuat calon tidak memenuhi syarat (epilepsi, depresi, vestibular,
 *     trauma kepala, penglihatan, terapi rutin, hamil, usia di luar 18–25,
 *     tidak bersedia prosedur hijab) TIDAK disimpan; hanya dicatat anonim
 *     (waktu + peran + kode umum) di tab Tolak_Anonim.

 *   - v1.1: subject boleh mahasiswa ATAU non-mahasiswa (usia 18–25 berlaku untuk semua). Status
 *     disimpan di kolom "Status peserta"; kampus/prodi atau kegiatan di "Kampus - Prodi / Kegiatan".
 *   - Konfigurasi (kuota, usia, kunci, buka/tutup) dibaca dari tab Konfigurasi,
 *     jadi mengubahnya tidak perlu deploy ulang.
 */

// --- Dibangkitkan dari spec.py: HARUS identik dengan tab di spreadsheet. Jangan diubah manual. ---
const SHEET = { SUBJECT: 'Subject', ASISTEN: 'Asisten', CFG: 'Konfigurasi', REKAP: 'Rekap', TOLAK: 'Tolak_Anonim', LOG: 'Log', INFO: 'Petunjuk' };
const HEADERS = {"Subject": ["ID", "Waktu Daftar", "Nama", "JK (L/P)", "Lokasi", "Jilbab (X/V)", "Usia (th)", "Status peserta", "BB (kg)", "TB (cm)", "BMI (estimasi)", "Kelompok BMI", "Epilepsi", "Depresi", "Alergi gel", "Status Web", "Skrining lain lolos", "No. WhatsApp", "Email", "NIM", "Kampus - Prodi / Kegiatan", "Rekening / E-wallet", "Versi IC dibaca", "Setuju protokol", "Tanggal tersedia", "Jam tersedia", "Catatan peserta", "Catatan sistem", "Tindak lanjut", "Tanggal sesi", "Kode partisipan", "Catatan peneliti"], "Asisten": ["ID", "Waktu Daftar", "Nama", "JK (L/P)", "Usia (th)", "Pendidikan", "Status studi", "Institusi - Prodi", "Keahlian", "Pengalaman", "Bersedia ke Boyolali", "Moda ke Boyolali", "Tanggapan honor", "Setuju protokol-tugas", "Tanggal wawancara", "Jam wawancara", "Tanggal bisa bertugas", "No. WhatsApp", "Email", "Domisili", "Catatan honor", "Catatan peserta", "Status Web", "Catatan sistem", "Tindak lanjut", "Tanggal wawancara (terjadwal)", "Pertimbangan", "Catatan peneliti"], "Tolak_Anonim": ["Waktu", "Peran", "Alasan"], "Log": ["Waktu", "Level", "Pesan"]};
const WIDTHS = {"Subject": [9, 17, 24, 8, 11, 9, 8, 14, 8, 8, 10, 17, 11, 11, 9, 15, 11, 15, 26, 14, 32, 16, 15, 10, 36, 24, 30, 30, 13, 13, 13, 30], "Asisten": [9, 17, 24, 8, 8, 12, 16, 28, 36, 36, 14, 18, 26, 11, 36, 22, 36, 15, 26, 16, 28, 28, 12, 26, 17, 16, 30, 30], "Tolak_Anonim": [17, 10, 14], "Log": [17, 9, 90]};
const KINDS = {"Subject": ["auto", "auto", "auto", "auto", "auto", "auto", "auto", "auto", "auto", "auto", "auto", "auto", "auto", "auto", "auto", "auto", "auto", "txt", "auto", "txt", "auto", "auto", "auto", "auto", "txt", "txt", "auto", "auto", "man", "man", "man", "man"], "Asisten": ["auto", "auto", "auto", "auto", "auto", "auto", "auto", "auto", "auto", "auto", "auto", "auto", "auto", "auto", "txt", "txt", "txt", "txt", "auto", "auto", "auto", "auto", "auto", "auto", "man", "man", "man", "man"], "Tolak_Anonim": ["auto", "auto", "auto"], "Log": ["auto", "auto", "auto"]};   // auto = diisi server, man = diisi peneliti, txt = paksa teks
const TL = {"Subject": ["Baru", "Dihubungi", "Terjadwal", "Hadir", "Cadangan", "Batal", "Tidak hadir"], "Asisten": ["Baru", "Dihubungi", "Wawancara terjadwal", "Diterima", "Cadangan", "Tidak lanjut"]};
const GROUPS = ["Kurus", "Normal", "BB lebih–obesitas"];
const CFG_DEFAULTS = [
  ["PENDAFTARAN_SUBJECT_BUKA", true, "TRUE/FALSE. FALSE = server menolak pendaftaran subject baru."],
  ["PENDAFTARAN_ASISTEN_BUKA", true, "TRUE/FALSE. FALSE = server menolak pendaftaran asisten baru."],
  ["FORM_KEY", "d32PQUh5c7s4", "Harus sama dengan CONFIG.FORM_KEY di index.html. Hanya pagar ringan terhadap bot, bukan rahasia."],
  ["UMUR_MIN", 18, "Batas bawah usia subject (tahun). Berlaku untuk semua pendaftar, mahasiswa maupun non-mahasiswa: 18–25."],
  ["UMUR_MAX", 25, "Batas atas usia subject (tahun). Berlaku untuk semua pendaftar."],
  ["BMI_KURUS_MAX", 18.5, "BMI < nilai ini = Kurus (Asia-Pasifik, WHO 2004)."],
  ["BMI_NORMAL_MAX", 23, "BMI < nilai ini = Normal; ≥ nilai ini = BB lebih–obesitas."],
  ["KUOTA_PER_SEL", 5, "Kuota per kelompok BMI × jenis kelamin (5 L + 5 P = 10 per kelompok). Sel penuh → status Cadangan."],
  ["TGL_MULAI", "2027-01-01", "PERKIRAAN awal pengambilan data. Hanya untuk tab Rekap. Samakan dengan index.html."],
  ["TGL_SELESAI", "2027-02-28", "PERKIRAAN akhir pengambilan data. Maksimal 21 hari ditampilkan di Rekap."],
  ["WAWANCARA_MULAI", "2027-01-01", "PERKIRAAN awal jendela wawancara asisten."],
  ["WAWANCARA_SELESAI", "2027-02-28", "PERKIRAAN akhir jendela wawancara asisten. Maksimal 31 hari ditampilkan."],
  ["MIN_WAKTU_ISI_DETIK", 8, "Formulir yang terkirim lebih cepat dari ini dianggap bot (diabaikan diam-diam). Set 0 saat menguji dengan skrip."],
  ["MAKS_DAFTAR_PER_JAM", 120, "Pengaman: server menolak bila pendaftaran masuk melebihi jumlah ini dalam 1 jam."]
];
const CFG_DATE_MIGRATIONS = {
  TGL_MULAI: ["2026-12-10", "2027-01-01"],
  TGL_SELESAI: ["2026-12-24", "2027-02-28"],
  WAWANCARA_MULAI: ["2026-11-02", "2027-01-01"],
  WAWANCARA_SELESAI: ["2026-11-27", "2027-02-28"]
};
const REKAP = [["A1", "Rekap pendaftaran web — Penelitian Cybersickness VR", "title"], ["A2", "Semua angka dihitung otomatis dari tab Subject / Asisten / Tolak_Anonim. BMI & kelompok = estimasi dari isian peserta; penentuan akhir setelah diukur langsung (IC Bagian 2).", "note"], ["A4", "Ringkasan", "h"], ["B4", "Jumlah", "h"], ["A5", "Subject terdaftar", "label"], ["B5", "=COUNTIF(Subject!$A$2:$A$1000,\"S-*\")", "num"], ["A6", "  Status Web: Layak (termasuk ‘cek gel’)", "label"], ["B6", "=COUNTIF(Subject!$P$2:$P$1000,\"Layak*\")", "num"], ["A7", "  Status Web: Cadangan (sel kuota penuh)", "label"], ["B7", "=COUNTIF(Subject!$P$2:$P$1000,\"Cadangan\")", "num"], ["A8", "  Tindak lanjut: Dihubungi", "label"], ["B8", "=COUNTIF(Subject!$AC$2:$AC$1000,\"Dihubungi\")", "num"], ["A9", "  Tindak lanjut: Terjadwal", "label"], ["B9", "=COUNTIF(Subject!$AC$2:$AC$1000,\"Terjadwal\")", "num"], ["A10", "  Tindak lanjut: Hadir", "label"], ["B10", "=COUNTIF(Subject!$AC$2:$AC$1000,\"Hadir\")", "num"], ["A11", "  Tindak lanjut: Batal + Tidak hadir", "label"], ["B11", "=COUNTIF(Subject!$AC$2:$AC$1000,\"Batal\")+COUNTIF(Subject!$AC$2:$AC$1000,\"Tidak hadir\")", "num"], ["A12", "Asisten terdaftar", "label"], ["B12", "=COUNTIF(Asisten!$A$2:$A$1000,\"A-*\")", "num"], ["A13", "  Asisten bersedia ke Boyolali (Ya)", "label"], ["B13", "=COUNTIF(Asisten!$K$2:$K$1000,\"Ya\")", "num"], ["A14", "Disaring otomatis di web (anonim, tanpa identitas)", "label"], ["B14", "=COUNTA(Tolak_Anonim!$A$2:$A$1000)", "num"], ["A16", "Kuota kelompok BMI (status Layak*, estimasi web)", "h"], ["B16", "Laki", "h"], ["C16", "Perempuan", "h"], ["D16", "Total", "h"], ["E16", "Target", "h"], ["F16", "Sisa", "h"], ["A17", "Kurus", "label"], ["B17", "=COUNTIFS(Subject!$L$2:$L$1000,$A17,Subject!$D$2:$D$1000,\"L\",Subject!$P$2:$P$1000,\"Layak*\")", "num"], ["C17", "=COUNTIFS(Subject!$L$2:$L$1000,$A17,Subject!$D$2:$D$1000,\"P\",Subject!$P$2:$P$1000,\"Layak*\")", "num"], ["D17", "=B17+C17", "num"], ["E17", "=Konfigurasi!$B$9*2", "num"], ["F17", "=E17-D17", "num"], ["A18", "Normal", "label"], ["B18", "=COUNTIFS(Subject!$L$2:$L$1000,$A18,Subject!$D$2:$D$1000,\"L\",Subject!$P$2:$P$1000,\"Layak*\")", "num"], ["C18", "=COUNTIFS(Subject!$L$2:$L$1000,$A18,Subject!$D$2:$D$1000,\"P\",Subject!$P$2:$P$1000,\"Layak*\")", "num"], ["D18", "=B18+C18", "num"], ["E18", "=Konfigurasi!$B$9*2", "num"], ["F18", "=E18-D18", "num"], ["A19", "BB lebih–obesitas", "label"], ["B19", "=COUNTIFS(Subject!$L$2:$L$1000,$A19,Subject!$D$2:$D$1000,\"L\",Subject!$P$2:$P$1000,\"Layak*\")", "num"], ["C19", "=COUNTIFS(Subject!$L$2:$L$1000,$A19,Subject!$D$2:$D$1000,\"P\",Subject!$P$2:$P$1000,\"Layak*\")", "num"], ["D19", "=B19+C19", "num"], ["E19", "=Konfigurasi!$B$9*2", "num"], ["F19", "=E19-D19", "num"], ["A20", "Total", "tot"], ["B20", "=SUM(B17:B19)", "tot"], ["C20", "=SUM(C17:C19)", "tot"], ["D20", "=SUM(D17:D19)", "tot"], ["E20", "=SUM(E17:E19)", "tot"], ["F20", "=SUM(F17:F19)", "tot"], ["A21", "Sisa negatif = melebihi target (calon cadangan). Target total = 30 (15 L + 15 P).", "note"], ["A23", "Penyaringan otomatis di web (anonim)", "h"], ["B23", "Subject", "h"], ["C23", "Asisten", "h"], ["A24", "usia — usia di luar rentang", "label"], ["B24", "=COUNTIFS(Tolak_Anonim!$B$2:$B$1000,\"Subject\",Tolak_Anonim!$C$2:$C$1000,\"usia\")", "num"], ["C24", "=COUNTIFS(Tolak_Anonim!$B$2:$B$1000,\"Asisten\",Tolak_Anonim!$C$2:$C$1000,\"usia\")", "num"], ["A25", "status_mhs — (web lama; tak dipakai sejak v1.1)", "label"], ["B25", "=COUNTIFS(Tolak_Anonim!$B$2:$B$1000,\"Subject\",Tolak_Anonim!$C$2:$C$1000,\"status_mhs\")", "num"], ["C25", "=COUNTIFS(Tolak_Anonim!$B$2:$B$1000,\"Asisten\",Tolak_Anonim!$C$2:$C$1000,\"status_mhs\")", "num"], ["A26", "kesehatan — kriteria kesehatan/keselamatan", "label"], ["B26", "=COUNTIFS(Tolak_Anonim!$B$2:$B$1000,\"Subject\",Tolak_Anonim!$C$2:$C$1000,\"kesehatan\")", "num"], ["C26", "=COUNTIFS(Tolak_Anonim!$B$2:$B$1000,\"Asisten\",Tolak_Anonim!$C$2:$C$1000,\"kesehatan\")", "num"], ["A27", "hamil — hamil", "label"], ["B27", "=COUNTIFS(Tolak_Anonim!$B$2:$B$1000,\"Subject\",Tolak_Anonim!$C$2:$C$1000,\"hamil\")", "num"], ["C27", "=COUNTIFS(Tolak_Anonim!$B$2:$B$1000,\"Asisten\",Tolak_Anonim!$C$2:$C$1000,\"hamil\")", "num"], ["A28", "hijab — tidak bersedia prosedur hijab", "label"], ["B28", "=COUNTIFS(Tolak_Anonim!$B$2:$B$1000,\"Subject\",Tolak_Anonim!$C$2:$C$1000,\"hijab\")", "num"], ["C28", "=COUNTIFS(Tolak_Anonim!$B$2:$B$1000,\"Asisten\",Tolak_Anonim!$C$2:$C$1000,\"hijab\")", "num"], ["A29", "lainnya — lainnya", "label"], ["B29", "=COUNTIFS(Tolak_Anonim!$B$2:$B$1000,\"Subject\",Tolak_Anonim!$C$2:$C$1000,\"lainnya\")", "num"], ["C29", "=COUNTIFS(Tolak_Anonim!$B$2:$B$1000,\"Asisten\",Tolak_Anonim!$C$2:$C$1000,\"lainnya\")", "num"], ["A30", "Kriteria kesehatan digabung dalam satu kode agar tidak ada rincian per penyakit.", "note"], ["A32", "Ketersediaan per tanggal pengambilan data (perkiraan; atur di Konfigurasi)", "h"], ["B32", "Hari", "h"], ["C32", "Subject Layak*", "h"], ["D32", "Subject semua", "h"], ["E32", "Asisten bisa bertugas", "h"], ["A33", "=IF(Konfigurasi!$B$10+0<=Konfigurasi!$B$11,Konfigurasi!$B$10+0,\"\")", "date"], ["B33", "=IF(A33=\"\",\"\",TEXT(A33,\"ddd\"))", "day"], ["C33", "=IF(A33=\"\",\"\",COUNTIFS(Subject!$Y$2:$Y$1000,\"*\"&TEXT(A33,\"yyyy-mm-dd\")&\"*\",Subject!$P$2:$P$1000,\"Layak*\"))", "num"], ["D33", "=IF(A33=\"\",\"\",COUNTIF(Subject!$Y$2:$Y$1000,\"*\"&TEXT(A33,\"yyyy-mm-dd\")&\"*\"))", "num"], ["E33", "=IF(A33=\"\",\"\",COUNTIF(Asisten!$Q$2:$Q$1000,\"*\"&TEXT(A33,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A34", "=IF(Konfigurasi!$B$10+1<=Konfigurasi!$B$11,Konfigurasi!$B$10+1,\"\")", "date"], ["B34", "=IF(A34=\"\",\"\",TEXT(A34,\"ddd\"))", "day"], ["C34", "=IF(A34=\"\",\"\",COUNTIFS(Subject!$Y$2:$Y$1000,\"*\"&TEXT(A34,\"yyyy-mm-dd\")&\"*\",Subject!$P$2:$P$1000,\"Layak*\"))", "num"], ["D34", "=IF(A34=\"\",\"\",COUNTIF(Subject!$Y$2:$Y$1000,\"*\"&TEXT(A34,\"yyyy-mm-dd\")&\"*\"))", "num"], ["E34", "=IF(A34=\"\",\"\",COUNTIF(Asisten!$Q$2:$Q$1000,\"*\"&TEXT(A34,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A35", "=IF(Konfigurasi!$B$10+2<=Konfigurasi!$B$11,Konfigurasi!$B$10+2,\"\")", "date"], ["B35", "=IF(A35=\"\",\"\",TEXT(A35,\"ddd\"))", "day"], ["C35", "=IF(A35=\"\",\"\",COUNTIFS(Subject!$Y$2:$Y$1000,\"*\"&TEXT(A35,\"yyyy-mm-dd\")&\"*\",Subject!$P$2:$P$1000,\"Layak*\"))", "num"], ["D35", "=IF(A35=\"\",\"\",COUNTIF(Subject!$Y$2:$Y$1000,\"*\"&TEXT(A35,\"yyyy-mm-dd\")&\"*\"))", "num"], ["E35", "=IF(A35=\"\",\"\",COUNTIF(Asisten!$Q$2:$Q$1000,\"*\"&TEXT(A35,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A36", "=IF(Konfigurasi!$B$10+3<=Konfigurasi!$B$11,Konfigurasi!$B$10+3,\"\")", "date"], ["B36", "=IF(A36=\"\",\"\",TEXT(A36,\"ddd\"))", "day"], ["C36", "=IF(A36=\"\",\"\",COUNTIFS(Subject!$Y$2:$Y$1000,\"*\"&TEXT(A36,\"yyyy-mm-dd\")&\"*\",Subject!$P$2:$P$1000,\"Layak*\"))", "num"], ["D36", "=IF(A36=\"\",\"\",COUNTIF(Subject!$Y$2:$Y$1000,\"*\"&TEXT(A36,\"yyyy-mm-dd\")&\"*\"))", "num"], ["E36", "=IF(A36=\"\",\"\",COUNTIF(Asisten!$Q$2:$Q$1000,\"*\"&TEXT(A36,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A37", "=IF(Konfigurasi!$B$10+4<=Konfigurasi!$B$11,Konfigurasi!$B$10+4,\"\")", "date"], ["B37", "=IF(A37=\"\",\"\",TEXT(A37,\"ddd\"))", "day"], ["C37", "=IF(A37=\"\",\"\",COUNTIFS(Subject!$Y$2:$Y$1000,\"*\"&TEXT(A37,\"yyyy-mm-dd\")&\"*\",Subject!$P$2:$P$1000,\"Layak*\"))", "num"], ["D37", "=IF(A37=\"\",\"\",COUNTIF(Subject!$Y$2:$Y$1000,\"*\"&TEXT(A37,\"yyyy-mm-dd\")&\"*\"))", "num"], ["E37", "=IF(A37=\"\",\"\",COUNTIF(Asisten!$Q$2:$Q$1000,\"*\"&TEXT(A37,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A38", "=IF(Konfigurasi!$B$10+5<=Konfigurasi!$B$11,Konfigurasi!$B$10+5,\"\")", "date"], ["B38", "=IF(A38=\"\",\"\",TEXT(A38,\"ddd\"))", "day"], ["C38", "=IF(A38=\"\",\"\",COUNTIFS(Subject!$Y$2:$Y$1000,\"*\"&TEXT(A38,\"yyyy-mm-dd\")&\"*\",Subject!$P$2:$P$1000,\"Layak*\"))", "num"], ["D38", "=IF(A38=\"\",\"\",COUNTIF(Subject!$Y$2:$Y$1000,\"*\"&TEXT(A38,\"yyyy-mm-dd\")&\"*\"))", "num"], ["E38", "=IF(A38=\"\",\"\",COUNTIF(Asisten!$Q$2:$Q$1000,\"*\"&TEXT(A38,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A39", "=IF(Konfigurasi!$B$10+6<=Konfigurasi!$B$11,Konfigurasi!$B$10+6,\"\")", "date"], ["B39", "=IF(A39=\"\",\"\",TEXT(A39,\"ddd\"))", "day"], ["C39", "=IF(A39=\"\",\"\",COUNTIFS(Subject!$Y$2:$Y$1000,\"*\"&TEXT(A39,\"yyyy-mm-dd\")&\"*\",Subject!$P$2:$P$1000,\"Layak*\"))", "num"], ["D39", "=IF(A39=\"\",\"\",COUNTIF(Subject!$Y$2:$Y$1000,\"*\"&TEXT(A39,\"yyyy-mm-dd\")&\"*\"))", "num"], ["E39", "=IF(A39=\"\",\"\",COUNTIF(Asisten!$Q$2:$Q$1000,\"*\"&TEXT(A39,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A40", "=IF(Konfigurasi!$B$10+7<=Konfigurasi!$B$11,Konfigurasi!$B$10+7,\"\")", "date"], ["B40", "=IF(A40=\"\",\"\",TEXT(A40,\"ddd\"))", "day"], ["C40", "=IF(A40=\"\",\"\",COUNTIFS(Subject!$Y$2:$Y$1000,\"*\"&TEXT(A40,\"yyyy-mm-dd\")&\"*\",Subject!$P$2:$P$1000,\"Layak*\"))", "num"], ["D40", "=IF(A40=\"\",\"\",COUNTIF(Subject!$Y$2:$Y$1000,\"*\"&TEXT(A40,\"yyyy-mm-dd\")&\"*\"))", "num"], ["E40", "=IF(A40=\"\",\"\",COUNTIF(Asisten!$Q$2:$Q$1000,\"*\"&TEXT(A40,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A41", "=IF(Konfigurasi!$B$10+8<=Konfigurasi!$B$11,Konfigurasi!$B$10+8,\"\")", "date"], ["B41", "=IF(A41=\"\",\"\",TEXT(A41,\"ddd\"))", "day"], ["C41", "=IF(A41=\"\",\"\",COUNTIFS(Subject!$Y$2:$Y$1000,\"*\"&TEXT(A41,\"yyyy-mm-dd\")&\"*\",Subject!$P$2:$P$1000,\"Layak*\"))", "num"], ["D41", "=IF(A41=\"\",\"\",COUNTIF(Subject!$Y$2:$Y$1000,\"*\"&TEXT(A41,\"yyyy-mm-dd\")&\"*\"))", "num"], ["E41", "=IF(A41=\"\",\"\",COUNTIF(Asisten!$Q$2:$Q$1000,\"*\"&TEXT(A41,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A42", "=IF(Konfigurasi!$B$10+9<=Konfigurasi!$B$11,Konfigurasi!$B$10+9,\"\")", "date"], ["B42", "=IF(A42=\"\",\"\",TEXT(A42,\"ddd\"))", "day"], ["C42", "=IF(A42=\"\",\"\",COUNTIFS(Subject!$Y$2:$Y$1000,\"*\"&TEXT(A42,\"yyyy-mm-dd\")&\"*\",Subject!$P$2:$P$1000,\"Layak*\"))", "num"], ["D42", "=IF(A42=\"\",\"\",COUNTIF(Subject!$Y$2:$Y$1000,\"*\"&TEXT(A42,\"yyyy-mm-dd\")&\"*\"))", "num"], ["E42", "=IF(A42=\"\",\"\",COUNTIF(Asisten!$Q$2:$Q$1000,\"*\"&TEXT(A42,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A43", "=IF(Konfigurasi!$B$10+10<=Konfigurasi!$B$11,Konfigurasi!$B$10+10,\"\")", "date"], ["B43", "=IF(A43=\"\",\"\",TEXT(A43,\"ddd\"))", "day"], ["C43", "=IF(A43=\"\",\"\",COUNTIFS(Subject!$Y$2:$Y$1000,\"*\"&TEXT(A43,\"yyyy-mm-dd\")&\"*\",Subject!$P$2:$P$1000,\"Layak*\"))", "num"], ["D43", "=IF(A43=\"\",\"\",COUNTIF(Subject!$Y$2:$Y$1000,\"*\"&TEXT(A43,\"yyyy-mm-dd\")&\"*\"))", "num"], ["E43", "=IF(A43=\"\",\"\",COUNTIF(Asisten!$Q$2:$Q$1000,\"*\"&TEXT(A43,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A44", "=IF(Konfigurasi!$B$10+11<=Konfigurasi!$B$11,Konfigurasi!$B$10+11,\"\")", "date"], ["B44", "=IF(A44=\"\",\"\",TEXT(A44,\"ddd\"))", "day"], ["C44", "=IF(A44=\"\",\"\",COUNTIFS(Subject!$Y$2:$Y$1000,\"*\"&TEXT(A44,\"yyyy-mm-dd\")&\"*\",Subject!$P$2:$P$1000,\"Layak*\"))", "num"], ["D44", "=IF(A44=\"\",\"\",COUNTIF(Subject!$Y$2:$Y$1000,\"*\"&TEXT(A44,\"yyyy-mm-dd\")&\"*\"))", "num"], ["E44", "=IF(A44=\"\",\"\",COUNTIF(Asisten!$Q$2:$Q$1000,\"*\"&TEXT(A44,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A45", "=IF(Konfigurasi!$B$10+12<=Konfigurasi!$B$11,Konfigurasi!$B$10+12,\"\")", "date"], ["B45", "=IF(A45=\"\",\"\",TEXT(A45,\"ddd\"))", "day"], ["C45", "=IF(A45=\"\",\"\",COUNTIFS(Subject!$Y$2:$Y$1000,\"*\"&TEXT(A45,\"yyyy-mm-dd\")&\"*\",Subject!$P$2:$P$1000,\"Layak*\"))", "num"], ["D45", "=IF(A45=\"\",\"\",COUNTIF(Subject!$Y$2:$Y$1000,\"*\"&TEXT(A45,\"yyyy-mm-dd\")&\"*\"))", "num"], ["E45", "=IF(A45=\"\",\"\",COUNTIF(Asisten!$Q$2:$Q$1000,\"*\"&TEXT(A45,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A46", "=IF(Konfigurasi!$B$10+13<=Konfigurasi!$B$11,Konfigurasi!$B$10+13,\"\")", "date"], ["B46", "=IF(A46=\"\",\"\",TEXT(A46,\"ddd\"))", "day"], ["C46", "=IF(A46=\"\",\"\",COUNTIFS(Subject!$Y$2:$Y$1000,\"*\"&TEXT(A46,\"yyyy-mm-dd\")&\"*\",Subject!$P$2:$P$1000,\"Layak*\"))", "num"], ["D46", "=IF(A46=\"\",\"\",COUNTIF(Subject!$Y$2:$Y$1000,\"*\"&TEXT(A46,\"yyyy-mm-dd\")&\"*\"))", "num"], ["E46", "=IF(A46=\"\",\"\",COUNTIF(Asisten!$Q$2:$Q$1000,\"*\"&TEXT(A46,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A47", "=IF(Konfigurasi!$B$10+14<=Konfigurasi!$B$11,Konfigurasi!$B$10+14,\"\")", "date"], ["B47", "=IF(A47=\"\",\"\",TEXT(A47,\"ddd\"))", "day"], ["C47", "=IF(A47=\"\",\"\",COUNTIFS(Subject!$Y$2:$Y$1000,\"*\"&TEXT(A47,\"yyyy-mm-dd\")&\"*\",Subject!$P$2:$P$1000,\"Layak*\"))", "num"], ["D47", "=IF(A47=\"\",\"\",COUNTIF(Subject!$Y$2:$Y$1000,\"*\"&TEXT(A47,\"yyyy-mm-dd\")&\"*\"))", "num"], ["E47", "=IF(A47=\"\",\"\",COUNTIF(Asisten!$Q$2:$Q$1000,\"*\"&TEXT(A47,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A48", "=IF(Konfigurasi!$B$10+15<=Konfigurasi!$B$11,Konfigurasi!$B$10+15,\"\")", "date"], ["B48", "=IF(A48=\"\",\"\",TEXT(A48,\"ddd\"))", "day"], ["C48", "=IF(A48=\"\",\"\",COUNTIFS(Subject!$Y$2:$Y$1000,\"*\"&TEXT(A48,\"yyyy-mm-dd\")&\"*\",Subject!$P$2:$P$1000,\"Layak*\"))", "num"], ["D48", "=IF(A48=\"\",\"\",COUNTIF(Subject!$Y$2:$Y$1000,\"*\"&TEXT(A48,\"yyyy-mm-dd\")&\"*\"))", "num"], ["E48", "=IF(A48=\"\",\"\",COUNTIF(Asisten!$Q$2:$Q$1000,\"*\"&TEXT(A48,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A49", "=IF(Konfigurasi!$B$10+16<=Konfigurasi!$B$11,Konfigurasi!$B$10+16,\"\")", "date"], ["B49", "=IF(A49=\"\",\"\",TEXT(A49,\"ddd\"))", "day"], ["C49", "=IF(A49=\"\",\"\",COUNTIFS(Subject!$Y$2:$Y$1000,\"*\"&TEXT(A49,\"yyyy-mm-dd\")&\"*\",Subject!$P$2:$P$1000,\"Layak*\"))", "num"], ["D49", "=IF(A49=\"\",\"\",COUNTIF(Subject!$Y$2:$Y$1000,\"*\"&TEXT(A49,\"yyyy-mm-dd\")&\"*\"))", "num"], ["E49", "=IF(A49=\"\",\"\",COUNTIF(Asisten!$Q$2:$Q$1000,\"*\"&TEXT(A49,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A50", "=IF(Konfigurasi!$B$10+17<=Konfigurasi!$B$11,Konfigurasi!$B$10+17,\"\")", "date"], ["B50", "=IF(A50=\"\",\"\",TEXT(A50,\"ddd\"))", "day"], ["C50", "=IF(A50=\"\",\"\",COUNTIFS(Subject!$Y$2:$Y$1000,\"*\"&TEXT(A50,\"yyyy-mm-dd\")&\"*\",Subject!$P$2:$P$1000,\"Layak*\"))", "num"], ["D50", "=IF(A50=\"\",\"\",COUNTIF(Subject!$Y$2:$Y$1000,\"*\"&TEXT(A50,\"yyyy-mm-dd\")&\"*\"))", "num"], ["E50", "=IF(A50=\"\",\"\",COUNTIF(Asisten!$Q$2:$Q$1000,\"*\"&TEXT(A50,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A51", "=IF(Konfigurasi!$B$10+18<=Konfigurasi!$B$11,Konfigurasi!$B$10+18,\"\")", "date"], ["B51", "=IF(A51=\"\",\"\",TEXT(A51,\"ddd\"))", "day"], ["C51", "=IF(A51=\"\",\"\",COUNTIFS(Subject!$Y$2:$Y$1000,\"*\"&TEXT(A51,\"yyyy-mm-dd\")&\"*\",Subject!$P$2:$P$1000,\"Layak*\"))", "num"], ["D51", "=IF(A51=\"\",\"\",COUNTIF(Subject!$Y$2:$Y$1000,\"*\"&TEXT(A51,\"yyyy-mm-dd\")&\"*\"))", "num"], ["E51", "=IF(A51=\"\",\"\",COUNTIF(Asisten!$Q$2:$Q$1000,\"*\"&TEXT(A51,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A52", "=IF(Konfigurasi!$B$10+19<=Konfigurasi!$B$11,Konfigurasi!$B$10+19,\"\")", "date"], ["B52", "=IF(A52=\"\",\"\",TEXT(A52,\"ddd\"))", "day"], ["C52", "=IF(A52=\"\",\"\",COUNTIFS(Subject!$Y$2:$Y$1000,\"*\"&TEXT(A52,\"yyyy-mm-dd\")&\"*\",Subject!$P$2:$P$1000,\"Layak*\"))", "num"], ["D52", "=IF(A52=\"\",\"\",COUNTIF(Subject!$Y$2:$Y$1000,\"*\"&TEXT(A52,\"yyyy-mm-dd\")&\"*\"))", "num"], ["E52", "=IF(A52=\"\",\"\",COUNTIF(Asisten!$Q$2:$Q$1000,\"*\"&TEXT(A52,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A53", "=IF(Konfigurasi!$B$10+20<=Konfigurasi!$B$11,Konfigurasi!$B$10+20,\"\")", "date"], ["B53", "=IF(A53=\"\",\"\",TEXT(A53,\"ddd\"))", "day"], ["C53", "=IF(A53=\"\",\"\",COUNTIFS(Subject!$Y$2:$Y$1000,\"*\"&TEXT(A53,\"yyyy-mm-dd\")&\"*\",Subject!$P$2:$P$1000,\"Layak*\"))", "num"], ["D53", "=IF(A53=\"\",\"\",COUNTIF(Subject!$Y$2:$Y$1000,\"*\"&TEXT(A53,\"yyyy-mm-dd\")&\"*\"))", "num"], ["E53", "=IF(A53=\"\",\"\",COUNTIF(Asisten!$Q$2:$Q$1000,\"*\"&TEXT(A53,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A54", "Perkiraan kebutuhan: 1 hari ≈ 3–5 subject, total ≈ 6–10 hari (lihat Registri Parameter).", "note"], ["A56", "Ketersediaan asisten untuk wawancara", "h"], ["B56", "Hari", "h"], ["C56", "Asisten", "h"], ["A57", "=IF(Konfigurasi!$B$12+0<=Konfigurasi!$B$13,Konfigurasi!$B$12+0,\"\")", "date"], ["B57", "=IF(A57=\"\",\"\",TEXT(A57,\"ddd\"))", "day"], ["C57", "=IF(A57=\"\",\"\",COUNTIF(Asisten!$O$2:$O$1000,\"*\"&TEXT(A57,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A58", "=IF(Konfigurasi!$B$12+1<=Konfigurasi!$B$13,Konfigurasi!$B$12+1,\"\")", "date"], ["B58", "=IF(A58=\"\",\"\",TEXT(A58,\"ddd\"))", "day"], ["C58", "=IF(A58=\"\",\"\",COUNTIF(Asisten!$O$2:$O$1000,\"*\"&TEXT(A58,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A59", "=IF(Konfigurasi!$B$12+2<=Konfigurasi!$B$13,Konfigurasi!$B$12+2,\"\")", "date"], ["B59", "=IF(A59=\"\",\"\",TEXT(A59,\"ddd\"))", "day"], ["C59", "=IF(A59=\"\",\"\",COUNTIF(Asisten!$O$2:$O$1000,\"*\"&TEXT(A59,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A60", "=IF(Konfigurasi!$B$12+3<=Konfigurasi!$B$13,Konfigurasi!$B$12+3,\"\")", "date"], ["B60", "=IF(A60=\"\",\"\",TEXT(A60,\"ddd\"))", "day"], ["C60", "=IF(A60=\"\",\"\",COUNTIF(Asisten!$O$2:$O$1000,\"*\"&TEXT(A60,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A61", "=IF(Konfigurasi!$B$12+4<=Konfigurasi!$B$13,Konfigurasi!$B$12+4,\"\")", "date"], ["B61", "=IF(A61=\"\",\"\",TEXT(A61,\"ddd\"))", "day"], ["C61", "=IF(A61=\"\",\"\",COUNTIF(Asisten!$O$2:$O$1000,\"*\"&TEXT(A61,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A62", "=IF(Konfigurasi!$B$12+5<=Konfigurasi!$B$13,Konfigurasi!$B$12+5,\"\")", "date"], ["B62", "=IF(A62=\"\",\"\",TEXT(A62,\"ddd\"))", "day"], ["C62", "=IF(A62=\"\",\"\",COUNTIF(Asisten!$O$2:$O$1000,\"*\"&TEXT(A62,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A63", "=IF(Konfigurasi!$B$12+6<=Konfigurasi!$B$13,Konfigurasi!$B$12+6,\"\")", "date"], ["B63", "=IF(A63=\"\",\"\",TEXT(A63,\"ddd\"))", "day"], ["C63", "=IF(A63=\"\",\"\",COUNTIF(Asisten!$O$2:$O$1000,\"*\"&TEXT(A63,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A64", "=IF(Konfigurasi!$B$12+7<=Konfigurasi!$B$13,Konfigurasi!$B$12+7,\"\")", "date"], ["B64", "=IF(A64=\"\",\"\",TEXT(A64,\"ddd\"))", "day"], ["C64", "=IF(A64=\"\",\"\",COUNTIF(Asisten!$O$2:$O$1000,\"*\"&TEXT(A64,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A65", "=IF(Konfigurasi!$B$12+8<=Konfigurasi!$B$13,Konfigurasi!$B$12+8,\"\")", "date"], ["B65", "=IF(A65=\"\",\"\",TEXT(A65,\"ddd\"))", "day"], ["C65", "=IF(A65=\"\",\"\",COUNTIF(Asisten!$O$2:$O$1000,\"*\"&TEXT(A65,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A66", "=IF(Konfigurasi!$B$12+9<=Konfigurasi!$B$13,Konfigurasi!$B$12+9,\"\")", "date"], ["B66", "=IF(A66=\"\",\"\",TEXT(A66,\"ddd\"))", "day"], ["C66", "=IF(A66=\"\",\"\",COUNTIF(Asisten!$O$2:$O$1000,\"*\"&TEXT(A66,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A67", "=IF(Konfigurasi!$B$12+10<=Konfigurasi!$B$13,Konfigurasi!$B$12+10,\"\")", "date"], ["B67", "=IF(A67=\"\",\"\",TEXT(A67,\"ddd\"))", "day"], ["C67", "=IF(A67=\"\",\"\",COUNTIF(Asisten!$O$2:$O$1000,\"*\"&TEXT(A67,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A68", "=IF(Konfigurasi!$B$12+11<=Konfigurasi!$B$13,Konfigurasi!$B$12+11,\"\")", "date"], ["B68", "=IF(A68=\"\",\"\",TEXT(A68,\"ddd\"))", "day"], ["C68", "=IF(A68=\"\",\"\",COUNTIF(Asisten!$O$2:$O$1000,\"*\"&TEXT(A68,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A69", "=IF(Konfigurasi!$B$12+12<=Konfigurasi!$B$13,Konfigurasi!$B$12+12,\"\")", "date"], ["B69", "=IF(A69=\"\",\"\",TEXT(A69,\"ddd\"))", "day"], ["C69", "=IF(A69=\"\",\"\",COUNTIF(Asisten!$O$2:$O$1000,\"*\"&TEXT(A69,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A70", "=IF(Konfigurasi!$B$12+13<=Konfigurasi!$B$13,Konfigurasi!$B$12+13,\"\")", "date"], ["B70", "=IF(A70=\"\",\"\",TEXT(A70,\"ddd\"))", "day"], ["C70", "=IF(A70=\"\",\"\",COUNTIF(Asisten!$O$2:$O$1000,\"*\"&TEXT(A70,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A71", "=IF(Konfigurasi!$B$12+14<=Konfigurasi!$B$13,Konfigurasi!$B$12+14,\"\")", "date"], ["B71", "=IF(A71=\"\",\"\",TEXT(A71,\"ddd\"))", "day"], ["C71", "=IF(A71=\"\",\"\",COUNTIF(Asisten!$O$2:$O$1000,\"*\"&TEXT(A71,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A72", "=IF(Konfigurasi!$B$12+15<=Konfigurasi!$B$13,Konfigurasi!$B$12+15,\"\")", "date"], ["B72", "=IF(A72=\"\",\"\",TEXT(A72,\"ddd\"))", "day"], ["C72", "=IF(A72=\"\",\"\",COUNTIF(Asisten!$O$2:$O$1000,\"*\"&TEXT(A72,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A73", "=IF(Konfigurasi!$B$12+16<=Konfigurasi!$B$13,Konfigurasi!$B$12+16,\"\")", "date"], ["B73", "=IF(A73=\"\",\"\",TEXT(A73,\"ddd\"))", "day"], ["C73", "=IF(A73=\"\",\"\",COUNTIF(Asisten!$O$2:$O$1000,\"*\"&TEXT(A73,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A74", "=IF(Konfigurasi!$B$12+17<=Konfigurasi!$B$13,Konfigurasi!$B$12+17,\"\")", "date"], ["B74", "=IF(A74=\"\",\"\",TEXT(A74,\"ddd\"))", "day"], ["C74", "=IF(A74=\"\",\"\",COUNTIF(Asisten!$O$2:$O$1000,\"*\"&TEXT(A74,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A75", "=IF(Konfigurasi!$B$12+18<=Konfigurasi!$B$13,Konfigurasi!$B$12+18,\"\")", "date"], ["B75", "=IF(A75=\"\",\"\",TEXT(A75,\"ddd\"))", "day"], ["C75", "=IF(A75=\"\",\"\",COUNTIF(Asisten!$O$2:$O$1000,\"*\"&TEXT(A75,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A76", "=IF(Konfigurasi!$B$12+19<=Konfigurasi!$B$13,Konfigurasi!$B$12+19,\"\")", "date"], ["B76", "=IF(A76=\"\",\"\",TEXT(A76,\"ddd\"))", "day"], ["C76", "=IF(A76=\"\",\"\",COUNTIF(Asisten!$O$2:$O$1000,\"*\"&TEXT(A76,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A77", "=IF(Konfigurasi!$B$12+20<=Konfigurasi!$B$13,Konfigurasi!$B$12+20,\"\")", "date"], ["B77", "=IF(A77=\"\",\"\",TEXT(A77,\"ddd\"))", "day"], ["C77", "=IF(A77=\"\",\"\",COUNTIF(Asisten!$O$2:$O$1000,\"*\"&TEXT(A77,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A78", "=IF(Konfigurasi!$B$12+21<=Konfigurasi!$B$13,Konfigurasi!$B$12+21,\"\")", "date"], ["B78", "=IF(A78=\"\",\"\",TEXT(A78,\"ddd\"))", "day"], ["C78", "=IF(A78=\"\",\"\",COUNTIF(Asisten!$O$2:$O$1000,\"*\"&TEXT(A78,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A79", "=IF(Konfigurasi!$B$12+22<=Konfigurasi!$B$13,Konfigurasi!$B$12+22,\"\")", "date"], ["B79", "=IF(A79=\"\",\"\",TEXT(A79,\"ddd\"))", "day"], ["C79", "=IF(A79=\"\",\"\",COUNTIF(Asisten!$O$2:$O$1000,\"*\"&TEXT(A79,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A80", "=IF(Konfigurasi!$B$12+23<=Konfigurasi!$B$13,Konfigurasi!$B$12+23,\"\")", "date"], ["B80", "=IF(A80=\"\",\"\",TEXT(A80,\"ddd\"))", "day"], ["C80", "=IF(A80=\"\",\"\",COUNTIF(Asisten!$O$2:$O$1000,\"*\"&TEXT(A80,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A81", "=IF(Konfigurasi!$B$12+24<=Konfigurasi!$B$13,Konfigurasi!$B$12+24,\"\")", "date"], ["B81", "=IF(A81=\"\",\"\",TEXT(A81,\"ddd\"))", "day"], ["C81", "=IF(A81=\"\",\"\",COUNTIF(Asisten!$O$2:$O$1000,\"*\"&TEXT(A81,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A82", "=IF(Konfigurasi!$B$12+25<=Konfigurasi!$B$13,Konfigurasi!$B$12+25,\"\")", "date"], ["B82", "=IF(A82=\"\",\"\",TEXT(A82,\"ddd\"))", "day"], ["C82", "=IF(A82=\"\",\"\",COUNTIF(Asisten!$O$2:$O$1000,\"*\"&TEXT(A82,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A83", "=IF(Konfigurasi!$B$12+26<=Konfigurasi!$B$13,Konfigurasi!$B$12+26,\"\")", "date"], ["B83", "=IF(A83=\"\",\"\",TEXT(A83,\"ddd\"))", "day"], ["C83", "=IF(A83=\"\",\"\",COUNTIF(Asisten!$O$2:$O$1000,\"*\"&TEXT(A83,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A84", "=IF(Konfigurasi!$B$12+27<=Konfigurasi!$B$13,Konfigurasi!$B$12+27,\"\")", "date"], ["B84", "=IF(A84=\"\",\"\",TEXT(A84,\"ddd\"))", "day"], ["C84", "=IF(A84=\"\",\"\",COUNTIF(Asisten!$O$2:$O$1000,\"*\"&TEXT(A84,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A85", "=IF(Konfigurasi!$B$12+28<=Konfigurasi!$B$13,Konfigurasi!$B$12+28,\"\")", "date"], ["B85", "=IF(A85=\"\",\"\",TEXT(A85,\"ddd\"))", "day"], ["C85", "=IF(A85=\"\",\"\",COUNTIF(Asisten!$O$2:$O$1000,\"*\"&TEXT(A85,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A86", "=IF(Konfigurasi!$B$12+29<=Konfigurasi!$B$13,Konfigurasi!$B$12+29,\"\")", "date"], ["B86", "=IF(A86=\"\",\"\",TEXT(A86,\"ddd\"))", "day"], ["C86", "=IF(A86=\"\",\"\",COUNTIF(Asisten!$O$2:$O$1000,\"*\"&TEXT(A86,\"yyyy-mm-dd\")&\"*\"))", "num"], ["A87", "=IF(Konfigurasi!$B$12+30<=Konfigurasi!$B$13,Konfigurasi!$B$12+30,\"\")", "date"], ["B87", "=IF(A87=\"\",\"\",TEXT(A87,\"ddd\"))", "day"], ["C87", "=IF(A87=\"\",\"\",COUNTIF(Asisten!$O$2:$O$1000,\"*\"&TEXT(A87,\"yyyy-mm-dd\")&\"*\"))", "num"], ["H4", "Profil subject (status peserta)", "h"], ["I4", "Jumlah", "h"], ["H5", "Mahasiswa", "label"], ["I5", "=COUNTIF(Subject!$H$2:$H$1000,\"Mahasiswa\")", "num"], ["H6", "Non-mahasiswa", "label"], ["I6", "=COUNTIF(Subject!$H$2:$H$1000,\"Non-mahasiswa\")", "num"], ["H7", "    Bekerja", "label"], ["I7", "=COUNTIFS(Subject!$H$2:$H$1000,\"Non-mahasiswa\",Subject!$U$2:$U$1000,\"Bekerja*\")", "num"], ["H8", "    Wirausaha", "label"], ["I8", "=COUNTIFS(Subject!$H$2:$H$1000,\"Non-mahasiswa\",Subject!$U$2:$U$1000,\"Wirausaha*\")", "num"], ["H9", "    Sedang mencari kerja", "label"], ["I9", "=COUNTIFS(Subject!$H$2:$H$1000,\"Non-mahasiswa\",Subject!$U$2:$U$1000,\"Sedang mencari kerja*\")", "num"], ["H10", "    Pelajar SMA/SMK", "label"], ["I10", "=COUNTIFS(Subject!$H$2:$H$1000,\"Non-mahasiswa\",Subject!$U$2:$U$1000,\"Pelajar SMA/SMK*\")", "num"], ["H11", "    Lainnya", "label"], ["I11", "=COUNTIFS(Subject!$H$2:$H$1000,\"Non-mahasiswa\",Subject!$U$2:$U$1000,\"Lainnya*\")", "num"], ["H12", "Layak (termasuk ‘cek gel’): Mahasiswa", "label"], ["I12", "=COUNTIFS(Subject!$H$2:$H$1000,\"Mahasiswa\",Subject!$P$2:$P$1000,\"Layak*\")", "num"], ["H13", "Layak (termasuk ‘cek gel’): Non-mahasiswa", "label"], ["I13", "=COUNTIFS(Subject!$H$2:$H$1000,\"Non-mahasiswa\",Subject!$P$2:$P$1000,\"Layak*\")", "num"]];


const VERSION = '1.1';
const PREFIX_LAMA = /^(non-?\s?)?mahasiswa\s*[\u00B7\-:]\s*/i;   // awalan 'Mahasiswa · ' / 'Non-mahasiswa · ' dari versi web sebelumnya
const PEKERJAAN = ['Bekerja', 'Wirausaha', 'Sedang mencari kerja', 'Pelajar SMA/SMK', 'Lainnya'];
const TZ = 'Asia/Jakarta';
const MAX_BODY = 30000;
const MAX_ROWS = 1000;              // baris yang diformat/dihitung rumus

// ----------------------------------------------------------------------------
//  Endpoint
// ----------------------------------------------------------------------------

/** Cek kesehatan: buka URL /exec di browser. Tidak membuka data apa pun. */
function doGet() {
  const cfg = getCfg_();
  return json_({
    ok: true, service: 'cybersickness-registration', version: VERSION,
    open: { subject: bool_(cfg.PENDAFTARAN_SUBJECT_BUKA), asisten: bool_(cfg.PENDAFTARAN_ASISTEN_BUKA) }
  });
}

/** Menerima JSON (dikirim sebagai text/plain agar tanpa preflight CORS). */
function doPost(e) {
  let out;
  try {
    const raw = (e && e.postData && e.postData.contents) || '';
    if (!raw || raw.length > MAX_BODY) return json_(fail_('BAD_REQUEST', 'Permintaan tidak valid.'));
    out = route_(JSON.parse(raw));
  } catch (err) {
    log_('ERROR', String((err && err.stack) || err));
    out = fail_('SERVER_ERROR', 'Terjadi kendala di server. Coba lagi beberapa saat.');
  }
  return json_(out);
}

function route_(p) {
  if (!p || typeof p !== 'object') return fail_('BAD_REQUEST', 'Permintaan tidak valid.');
  const cfg = getCfg_();
  if (String(p.key || '') !== String(cfg.FORM_KEY)) return fail_('FORBIDDEN', 'Kunci formulir tidak cocok.');
  const type = String(p.type || '');
  if (['subject', 'asisten', 'screenout'].indexOf(type) < 0) return fail_('BAD_REQUEST', 'Jenis pendaftaran tidak dikenali.');

  // bot sederhana: honeypot terisi / formulir terlalu cepat → pura-pura sukses, tidak ditulis
  if (type !== 'screenout') {
    if (String(p.hp || '') !== '') return { ok: true, id: '' };
    if (Number(p.elapsed) < num_(cfg.MIN_WAKTU_ISI_DETIK, 8) * 1000) return { ok: true, id: '' };
    if (type === 'subject' && !bool_(cfg.PENDAFTARAN_SUBJECT_BUKA)) return fail_('CLOSED', 'Pendaftaran subject sedang ditutup.');
    if (type === 'asisten' && !bool_(cfg.PENDAFTARAN_ASISTEN_BUKA)) return fail_('CLOSED', 'Pendaftaran asisten sedang ditutup.');
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) return fail_('BUSY', 'Server sedang sibuk. Coba lagi dalam beberapa detik.');
  try {
    if (!rateOk_(type === 'screenout' ? 'x' : 'r', type === 'screenout' ? 300 : num_(cfg.MAKS_DAFTAR_PER_JAM, 120)))
      return fail_('BUSY', 'Terlalu banyak pendaftaran dalam waktu singkat. Coba lagi nanti.');
    if (type === 'screenout') return recordScreenout_(p);
    return type === 'subject' ? handleSubject_(p, cfg) : handleAsisten_(p, cfg);
  } finally {
    lock.releaseLock();
  }
}

// ----------------------------------------------------------------------------
//  Subject
// ----------------------------------------------------------------------------

function handleSubject_(p, cfg) {
  const err = {};
  const nama = clean_(p.nama, 80);                          if (nama.length < 3) err.nama = 'Isi nama lengkap.';
  const jk = pick_(p.jk, ['L', 'P']);                        if (!jk) err.jk = 'Pilih jenis kelamin.';
  const usia = intIn_(p.usia, 10, 80);                       if (usia === null) err.usia = 'Isi usia dalam angka.';
  // --- status peserta: mahasiswa ATAU non-mahasiswa (syarat usia sama untuk keduanya) -------------
  let statusP = pick_(p.status_peserta, ['Mahasiswa', 'Non-mahasiswa']);
  if (!statusP) {                                            // format lama (<1.1): turunkan dari mhs_baru / awalan kampus
    const kLama = clean_(p.kampus, 100);
    if (/^non-?\s?mahasiswa/i.test(kLama) || p.mhs_baru === 'T') statusP = 'Non-mahasiswa';
    else if (p.mhs_baru === 'Y' || kLama) statusP = 'Mahasiswa';
  }
  if (!statusP) err.status_peserta = 'Pilih status Anda: mahasiswa atau non-mahasiswa.';
  let nim = '', kampus = '';
  if (statusP === 'Mahasiswa') {
    nim = clean_(p.nim, 24).replace(/[^A-Za-z0-9\/.\-]/g, '');
    kampus = clean_(p.kampus_mhs !== undefined ? p.kampus_mhs : p.kampus, 100).replace(PREFIX_LAMA, '');
    if (kampus.length < 2) err.kampus_mhs = 'Isi kampus dan program studi.';
  } else if (statusP === 'Non-mahasiswa') {
    const kerja = pick_(p.pekerjaan, PEKERJAAN);
    const inst = clean_(p.instansi, 50);
    if (kerja) kampus = kerja + (inst ? ' - ' + inst : '');
    else if (p.pekerjaan === undefined && clean_(p.kampus, 100).replace(PREFIX_LAMA, '').length >= 2) kampus = clean_(p.kampus, 100).replace(PREFIX_LAMA, '');   // format lama
    else err.pekerjaan = 'Pilih kegiatan utama Anda.';
  }
  const wa = normPhone_(p.wa);                               if (!wa) err.wa = 'Nomor WhatsApp tidak valid (contoh 0812xxxxxxxx).';
  const email = clean_(p.email, 120).toLowerCase();          if (!/^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/.test(email)) err.email = 'Alamat email tidak valid.';
  const lokasi = arr_(p.lokasi, 2, 12).filter(function (x) { return x === 'YK' || x === 'BYL'; });
                                                              if (!lokasi.length) err.lokasi = 'Pilih minimal satu lokasi.';
  const bb = numIn_(p.bb, 30, 200);                          if (bb === null) err.bb = 'Berat badan 30–200 kg.';
  const tb = numIn_(p.tb, 120, 220);                         if (tb === null) err.tb = 'Tinggi badan 120–220 cm.';
  const epilepsi = pick_(p.epilepsi, ['Ada', 'Tidak ada']);  if (!epilepsi) err.epilepsi = 'Pilih salah satu.';
  const depresi = pick_(p.depresi, ['Ada', 'Tidak ada']);    if (!depresi) err.depresi = 'Pilih salah satu.';
  const vest = pick_(p.vestibular, ['Ya', 'Tidak']);         if (!vest) err.vestibular = 'Pilih salah satu.';
  const trauma = pick_(p.trauma, ['Ya', 'Tidak']);           if (!trauma) err.trauma = 'Pilih salah satu.';
  const lihat = pick_(p.penglihatan, ['Ya', 'Tidak']);       if (!lihat) err.penglihatan = 'Pilih salah satu.';
  const terapi = pick_(p.terapi, ['Ya', 'Tidak']);           if (!terapi) err.terapi = 'Pilih salah satu.';
  const gel = pick_(p.alergi_gel, ['Ya', 'Tidak']);          if (!gel) err.alergi_gel = 'Pilih salah satu.';
  let hamil = 'NA', jilbab = 'X', hijab = '';
  if (jk === 'P') {
    hamil = pick_(p.hamil, ['Ya', 'Tidak']);                 if (!hamil) err.hamil = 'Pilih salah satu.';
    jilbab = pick_(p.jilbab, ['V', 'X']);                    if (!jilbab) err.jilbab = 'Pilih salah satu.';
    if (jilbab === 'V') { hijab = pick_(p.hijab_bersedia, ['Ya', 'Tidak']); if (!hijab) err.hijab_bersedia = 'Pilih salah satu.'; }
  }
  const rek = pick_(p.rekening, ['Rekening bank', 'E-wallet', 'Keduanya', 'Belum punya']);
                                                              if (!rek) err.rekening = 'Pilih salah satu.';
  const icv = pick_(p.ic_versi, ['Ringkas', 'Lengkap', 'Ringkas + Lengkap']);
                                                              if (!icv) err.ic_versi = 'Buka informasi penelitian terlebih dahulu.';
  if (p.ic_baca !== true) err.ic_baca = 'Centang bahwa Anda telah membaca informasi penelitian.';
  if (p.protokol_setuju !== true) err.protokol_setuju = 'Centang kesediaan mengikuti protokol.';
  if (p.efek_paham !== true) err.efek_paham = 'Centang bahwa Anda memahami kemungkinan efek.';
  const tanggal = dates_(p.tanggal, 40);                     if (!tanggal.length) err.tanggal = 'Pilih minimal satu tanggal.';
  const jam = hours_(p.jam);                                  if (!jam.length) err.jam = 'Pilih minimal satu rentang jam.';
  const catatan = clean_(p.catatan, 300);
  if (Object.keys(err).length) return { ok: false, code: 'INVALID', errors: err };

  // --- penyaringan: tidak disimpan, hanya dihitung anonim ---------------------
  if (usia < num_(cfg.UMUR_MIN, 18) || usia > num_(cfg.UMUR_MAX, 25)) return screenoutResult_('Subject', 'usia');
  if (epilepsi !== 'Tidak ada' || depresi !== 'Tidak ada' || vest !== 'Tidak' ||
      trauma !== 'Tidak' || lihat !== 'Tidak' || terapi !== 'Tidak') return screenoutResult_('Subject', 'kesehatan');
  if (jk === 'P' && hamil !== 'Tidak') return screenoutResult_('Subject', 'hamil');
  if (jk === 'P' && jilbab === 'V' && hijab !== 'Ya') return screenoutResult_('Subject', 'hijab');

  // --- hitung di server -------------------------------------------------------
  const bmi = Math.round(bb / Math.pow(tb / 100, 2) * 10) / 10;
  const grup = bmi < num_(cfg.BMI_KURUS_MAX, 18.5) ? GROUPS[0] : (bmi < num_(cfg.BMI_NORMAL_MAX, 23) ? GROUPS[1] : GROUPS[2]);

  const sh = sheet_(SHEET.SUBJECT);
  migrateSubjectHeaders_(sh);                                // tab lama (<1.1) otomatis diperbarui
  const tbl = readTable_(sh);
  const dup = findRow_(tbl, 'No. WhatsApp', wa);
  if (dup) {                                                 // idempoten: kode lama dikembalikan, tidak menulis baris baru
    log_('INFO', 'Duplikat subject: ' + dup.id);
    return { ok: true, id: dup.id };
  }

  const sel = num_(cfg.KUOTA_PER_SEL, 5);
  let terisi = 0;
  tbl.rows.forEach(function (r) {
    if (String(r['Status Web']).indexOf('Layak') === 0 && r['Kelompok BMI'] === grup && r['JK (L/P)'] === jk) terisi++;
  });
  const catSys = [];
  let status = 'Layak';
  if (gel === 'Ya') { status = 'Layak - cek gel'; catSys.push('Alergi/kulit sensitif gel: tanyakan ulang & siapkan alternatif'); }
  if (terisi >= sel) { status = 'Cadangan'; catSys.push('Sel ' + grup + ' × ' + jk + ' sudah penuh saat mendaftar'); }
  if (bmi < 14 || bmi > 45) catSys.push('BMI estimasi di luar 14–45: cek isian BB/TB');

  const id = nextId_('S', tbl);
  appendRecord_(sh, {
    'ID': id, 'Waktu Daftar': new Date(), 'Nama': nama, 'JK (L/P)': jk, 'Lokasi': lokasi.join(', '),
    'Jilbab (X/V)': jilbab, 'Usia (th)': usia, 'Status peserta': statusP, 'BB (kg)': bb, 'TB (cm)': tb,
    'BMI (estimasi)': bmi, 'Kelompok BMI': grup, 'Epilepsi': 'Tidak ada', 'Depresi': 'Tidak ada',
    'Alergi gel': gel, 'Status Web': status, 'Skrining lain lolos': 'Ya', 'No. WhatsApp': wa, 'Email': email,
    'NIM': nim, 'Kampus - Prodi / Kegiatan': kampus, 'Rekening / E-wallet': rek, 'Versi IC dibaca': icv,
    'Setuju protokol': 'Ya', 'Tanggal tersedia': tanggal.join(', '), 'Jam tersedia': jam.join(', '),
    'Catatan peserta': catatan, 'Catatan sistem': catSys.join(' | '), 'Tindak lanjut': 'Baru'
  });
  return { ok: true, id: id };
}

// ----------------------------------------------------------------------------
//  Asisten
// ----------------------------------------------------------------------------

function handleAsisten_(p, cfg) {
  const err = {};
  const nama = clean_(p.nama, 80);                           if (nama.length < 3) err.nama = 'Isi nama lengkap.';
  const jk = pick_(p.jk, ['L', 'P']);                         if (!jk) err.jk = 'Pilih jenis kelamin.';
  const usia = intIn_(p.usia, 17, 80);                        if (usia === null) err.usia = 'Isi usia dalam angka.';
  const wa = normPhone_(p.wa);                                if (!wa) err.wa = 'Nomor WhatsApp tidak valid (contoh 0812xxxxxxxx).';
  const email = clean_(p.email, 120).toLowerCase();           if (!/^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/.test(email)) err.email = 'Alamat email tidak valid.';
  const domisili = clean_(p.domisili, 60);                    if (domisili.length < 2) err.domisili = 'Isi kota domisili.';
  const pend = pick_(p.pendidikan, ['SMA/SMK/MA', 'D3', 'S1', 'S2', 'S3', 'Lainnya']);
                                                               if (!pend) err.pendidikan = 'Pilih pendidikan.';
  const studi = pick_(p.status_studi, ['Sedang menempuh', 'Lulus']);
                                                               if (!studi) err.status_studi = 'Pilih salah satu.';
  const inst = clean_(p.institusi, 120);                      if (inst.length < 2) err.institusi = 'Isi institusi dan program studi.';
  const ahli = arr_(p.keahlian, 10, 60);                      if (!ahli.length) err.keahlian = 'Pilih minimal satu keahlian.';
  const ahliLain = clean_(p.keahlian_lain, 120);
  const pengalaman = clean_(p.pengalaman, 400);
  const boy = pick_(p.boyolali, ['Ya', 'Tidak', 'Bisa dengan syarat']);
                                                               if (!boy) err.boyolali = 'Pilih salah satu.';
  let moda = '';
  if (boy && boy !== 'Tidak') { moda = pick_(p.moda, ['KRL', 'Kendaraan sendiri', 'Perlu dijemput', 'Belum tahu']); if (!moda) err.moda = 'Pilih salah satu.'; }
  const honor = pick_(p.honor, ['Sesuai RAB penelitian', 'Ingin mendiskusikan dulu']);
                                                               if (!honor) err.honor = 'Pilih salah satu.';
  const honorCat = clean_(p.honor_catatan, 200);
  if (p.protokol_setuju !== true) err.protokol_setuju = 'Centang kesediaan mengikuti protokol dan tugas asisten.';
  const tglW = dates_(p.tgl_wawancara, 40);                   if (!tglW.length) err.tgl_wawancara = 'Pilih minimal satu tanggal wawancara.';
  const jamW = hours_(p.jam_wawancara);                       if (!jamW.length) err.jam_wawancara = 'Pilih minimal satu rentang jam.';
  const tglT = dates_(p.tgl_tugas, 40);                       if (!tglT.length) err.tgl_tugas = 'Pilih minimal satu tanggal bertugas.';
  const catatan = clean_(p.catatan, 300);
  if (Object.keys(err).length) return { ok: false, code: 'INVALID', errors: err };

  const sh = sheet_(SHEET.ASISTEN);
  const tbl = readTable_(sh);
  const dup = findRow_(tbl, 'No. WhatsApp', wa);
  if (dup) { log_('INFO', 'Duplikat asisten: ' + dup.id); return { ok: true, id: dup.id }; }

  const id = nextId_('A', tbl);
  appendRecord_(sh, {
    'ID': id, 'Waktu Daftar': new Date(), 'Nama': nama, 'JK (L/P)': jk, 'Usia (th)': usia, 'Pendidikan': pend,
    'Status studi': studi, 'Institusi - Prodi': inst,
    'Keahlian': ahli.join(', ') + (ahliLain ? ' | lain: ' + ahliLain : ''), 'Pengalaman': pengalaman,
    'Bersedia ke Boyolali': boy, 'Moda ke Boyolali': moda, 'Tanggapan honor': honor, 'Setuju protokol-tugas': 'Ya',
    'Tanggal wawancara': tglW.join(', '), 'Jam wawancara': jamW.join(', '), 'Tanggal bisa bertugas': tglT.join(', '),
    'No. WhatsApp': wa, 'Email': email, 'Domisili': domisili, 'Catatan honor': honorCat, 'Catatan peserta': catatan,
    'Status Web': 'Baru', 'Tindak lanjut': 'Baru'
  });
  return { ok: true, id: id };
}

// ----------------------------------------------------------------------------
//  Penyaringan anonim
// ----------------------------------------------------------------------------

function recordScreenout_(p) {
  const peran = pick_(p.role, ['Subject', 'Asisten']) || 'Subject';
  const alasan = pick_(p.reason, ['usia', 'status_mhs', 'kesehatan', 'hamil', 'hijab', 'lainnya']) || 'lainnya';
  appendRecord_(sheet_(SHEET.TOLAK), { 'Waktu': new Date(), 'Peran': peran, 'Alasan': alasan });
  return { ok: true, id: '' };
}

function screenoutResult_(peran, alasan) {
  recordScreenout_({ role: peran, reason: alasan });
  return { ok: false, code: 'SCREENOUT' };
}

// ----------------------------------------------------------------------------
//  Helper validasi
// ----------------------------------------------------------------------------

const CTRL_RE = new RegExp('[\\x00-\\x1F\\x7F' + String.fromCharCode(0x200B) + '-' + String.fromCharCode(0x200F) + String.fromCharCode(0x2028, 0x2029) + ']+', 'g');
function clean_(v, max) {
  let s = (v === null || v === undefined) ? '' : String(v);
  s = s.replace(CTRL_RE, ' ').replace(/\s+/g, ' ').trim();
  s = s.replace(/^[=+\-@\s]+/, '');                      // cegah formula injection di Sheets/Excel
  return s.slice(0, max);
}
function pick_(v, allowed) { const s = String(v === undefined || v === null ? '' : v); return allowed.indexOf(s) >= 0 ? s : ''; }
function num_(v, d) { const n = Number(v); return isFinite(n) && v !== '' && v !== null ? n : d; }
function bool_(v) { return v === true || String(v).toLowerCase() === 'true'; }
function intIn_(v, lo, hi) { const n = Number(v); return (isFinite(n) && v !== '' && v !== null && Math.floor(n) === n && n >= lo && n <= hi) ? n : null; }
function numIn_(v, lo, hi) {
  const n = Number(String(v).replace(',', '.'));
  return (isFinite(n) && v !== '' && v !== null && n >= lo && n <= hi) ? Math.round(n * 10) / 10 : null;
}
function arr_(v, maxN, maxLen) {
  if (!Array.isArray(v)) return [];
  const out = [];
  v.forEach(function (x) { const s = clean_(x, maxLen || 60); if (s && out.indexOf(s) < 0 && out.length < maxN) out.push(s); });
  return out;
}
function normPhone_(v) {
  let d = String(v === undefined || v === null ? '' : v).replace(/[^\d+]/g, '');
  d = d.replace(/^\+/, '').replace(/\D/g, '');
  if (d.indexOf('0') === 0) d = '62' + d.slice(1);
  else if (d.indexOf('8') === 0) d = '62' + d;
  return /^62\d{8,12}$/.test(d) ? d : '';
}
function dates_(v, maxN) {
  if (!Array.isArray(v)) return [];
  const now = Date.now(), out = [];
  v.forEach(function (x) {
    const s = String(x);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return;
    const t = Date.parse(s + 'T00:00:00Z');
    if (isNaN(t) || t < now - 2 * 86400000 || t > now + 500 * 86400000) return;
    if (out.indexOf(s) < 0 && out.length < maxN) out.push(s);
  });
  return out.sort();
}
function hours_(v) {
  if (!Array.isArray(v)) return [];
  const out = [];
  v.forEach(function (x) {
    const s = String(x).replace(/\s+/g, '');
    if (/^\d{2}[.:]\d{2}[–\-]\d{2}[.:]\d{2}$/.test(s) && out.indexOf(s) < 0 && out.length < 8) out.push(s);
  });
  return out.sort();
}

// ----------------------------------------------------------------------------
//  Helper sheet
// ----------------------------------------------------------------------------

function json_(obj) { return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON); }
function fail_(code, message) { return { ok: false, code: code, message: message }; }
function ss_() { return SpreadsheetApp.getActiveSpreadsheet(); }

function sheet_(name) {
  const sh = ss_().getSheetByName(name);
  if (!sh) throw new Error('Tab "' + name + '" tidak ada. Jalankan setup() lebih dulu.');
  return sh;
}

function getCfg_() {
  const cfg = {};
  CFG_DEFAULTS.forEach(function (r) { cfg[r[0]] = r[1]; });
  const sh = ss_().getSheetByName(SHEET.CFG);
  if (sh && sh.getLastRow() > 1) {
    sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach(function (r) {
      const k = String(r[0] || '').trim();
      if (k && r[1] !== '' && r[1] !== null) cfg[k] = r[1];
    });
  }
  return cfg;
}

/** Baca seluruh tab menjadi {head:[...], rows:[{header:nilai}]} (satu kali baca). */
function readTable_(sh) {
  const lr = sh.getLastRow(), lc = sh.getLastColumn();
  if (lc < 1) return { head: [], rows: [] };
  const vals = sh.getRange(1, 1, Math.max(lr, 1), lc).getValues();
  const head = vals[0].map(String);
  const rows = [];
  for (let i = 1; i < vals.length; i++) {
    const o = {};
    head.forEach(function (h, j) { o[h] = vals[i][j]; });
    rows.push(o);
  }
  return { head: head, rows: rows };
}
function findRow_(tbl, header, value) {
  for (let i = 0; i < tbl.rows.length; i++) {
    if (String(tbl.rows[i][header]).replace(/\D/g, '') === value) return { id: String(tbl.rows[i]['ID']) };
  }
  return null;
}

/** Tulis baris berdasarkan NAMA header, sehingga kolom boleh digeser/ditambah. */
function appendRecord_(sh, rec) {
  const lc = sh.getLastColumn();
  const head = sh.getRange(1, 1, 1, lc).getValues()[0].map(String);
  const row = head.map(function (h) { return Object.prototype.hasOwnProperty.call(rec, h) ? rec[h] : ''; });
  sh.getRange(sh.getLastRow() + 1, 1, 1, head.length).setValues([row]);
}

/** ID berurutan (S-0001/A-0001), tidak dipakai ulang walau baris dihapus. */
function nextId_(prefix, tbl) {
  const props = PropertiesService.getScriptProperties();
  const key = 'ctr_' + prefix;
  let n = Number(props.getProperty(key) || 0);
  tbl.rows.forEach(function (r) {
    const m = String(r['ID']).match(/^[SA]-(\d+)$/);
    if (m && String(r['ID']).charAt(0) === prefix) n = Math.max(n, Number(m[1]));
  });
  n += 1;
  props.setProperty(key, String(n));
  return prefix + '-' + ('0000' + n).slice(-4);
}

function rateOk_(bucket, max) {
  const cache = CacheService.getScriptCache();
  const k = 'cnt_' + bucket + '_' + Utilities.formatDate(new Date(), TZ, 'yyyyMMddHH');
  const n = Number(cache.get(k) || 0);
  if (n >= max) return false;
  cache.put(k, String(n + 1), 3600);
  return true;
}

function log_(level, msg) {
  try {
    const sh = ss_().getSheetByName(SHEET.LOG);
    if (!sh) return;
    sh.appendRow([new Date(), level, String(msg).slice(0, 800)]);
    if (sh.getLastRow() > 600) sh.deleteRows(2, 200);
  } catch (e) { /* log tidak boleh menggagalkan permintaan */ }
}

/** Tab Subject versi 1.0 → 1.1: ganti nama dua header & ubah nilai Y/T menjadi Mahasiswa/Non-mahasiswa. Aman diulang. */
function migrateSubjectHeaders_(sh) {
  const lc = sh.getLastColumn();
  if (lc < 1) return;
  const head = sh.getRange(1, 1, 1, lc).getValues()[0].map(function (x) { return String(x).trim(); });
  const ren = [['Mhs baru (Y/T)', 'Status peserta'], ['Kampus - Prodi', 'Kampus - Prodi / Kegiatan']];
  ren.forEach(function (r) {
    const i = head.indexOf(r[0]);
    if (i < 0 || head.indexOf(r[1]) >= 0) return;
    sh.getRange(1, i + 1).setValue(r[1]);
    head[i] = r[1];
    if (r[1] === 'Status peserta' && sh.getLastRow() > 1) {
      const rg = sh.getRange(2, i + 1, sh.getLastRow() - 1, 1);
      rg.setValues(rg.getValues().map(function (v) {
        const x = String(v[0]).trim();
        return [x === 'Y' ? 'Mahasiswa' : (x === 'T' ? 'Non-mahasiswa' : v[0])];
      }));
    }
  });
}

// ----------------------------------------------------------------------------
//  Setup (aman dijalankan berulang)
// ----------------------------------------------------------------------------

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Riset VR')
    .addItem('Setup / periksa struktur', 'setup')
    .addItem('Uji kirim: Subject (mahasiswa)', 'ujiSubject')
    .addItem('Uji kirim: Subject (non-mahasiswa)', 'ujiSubjectNonMhs')
    .addItem('Uji kirim: Asisten', 'ujiAsisten')
    .addItem('Hapus data uji', 'hapusDataUji')
    .addToUi();
}

function setup() {
  const ss = ss_();
  const shS = ss.getSheetByName(SHEET.SUBJECT);
  if (shS) migrateSubjectHeaders_(shS);
  ensureSheet_(ss, SHEET.SUBJECT);
  ensureSheet_(ss, SHEET.ASISTEN);
  ensureSheet_(ss, SHEET.TOLAK);
  ensureSheet_(ss, SHEET.LOG);
  ensureConfig_(ss);
  ensureRekap_(ss);
  ensureRekapProfil_(ss);
  ensureInfo_(ss);
  SpreadsheetApp.flush();
  const msg = 'Setup selesai. Tab: ' + ss.getSheets().map(function (s) { return s.getName(); }).join(', ');
  Logger.log(msg);
  try { ss.toast(msg, 'Riset VR', 8); } catch (e) { /* mode editor */ }
  return msg;
}

function ensureSheet_(ss, name) {
  let sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  const want = HEADERS[name], kinds = KINDS[name], widths = WIDTHS[name];
  let lc = Math.max(sh.getLastColumn(), 1);
  let have = sh.getRange(1, 1, 1, lc).getValues()[0].map(function (x) { return String(x).trim(); });
  if (have.every(function (x) { return x === ''; })) {
    sh.getRange(1, 1, 1, want.length).setValues([want]);
    have = want.slice();
  } else {
    want.forEach(function (h) {                          // tambahkan header yang belum ada (di kanan)
      if (have.indexOf(h) < 0) { sh.getRange(1, have.length + 1).setValue(h); have.push(h); }
    });
  }
  // gaya header + lebar + format teks
  want.forEach(function (h, i) {
    const c = have.indexOf(h) + 1;
    const cell = sh.getRange(1, c);
    const man = kinds[i] === 'man';
    cell.setFontWeight('bold').setHorizontalAlignment('center').setVerticalAlignment('middle').setWrap(true)
        .setBackground(man ? '#F2B705' : '#0B2A4A').setFontColor(man ? '#1F2933' : '#FFFFFF');
    sh.setColumnWidth(c, Math.round(widths[i] * 7.2));
    if (kinds[i] === 'txt') sh.getRange(2, c, MAX_ROWS, 1).setNumberFormat('@');
    if (h === 'Waktu Daftar' || h === 'Waktu') sh.getRange(2, c, MAX_ROWS, 1).setNumberFormat('yyyy-mm-dd hh:mm:ss');
  });
  sh.setFrozenRows(1);
  if (name === SHEET.SUBJECT || name === SHEET.ASISTEN) {
    sh.setFrozenColumns(3);
    sh.setRowHeight(1, 34);
    if (!sh.getFilter()) sh.getRange(1, 1, Math.max(sh.getLastRow(), 2), have.length).createFilter();
    // dropdown kolom peneliti
    const tlCol = have.indexOf('Tindak lanjut') + 1;
    if (tlCol > 0) {
      const rule = SpreadsheetApp.newDataValidation().requireValueInList(TL[name], true).setAllowInvalid(false).build();
      sh.getRange(2, tlCol, MAX_ROWS, 1).setDataValidation(rule);
    }
    // warna kondisional (hanya bila belum ada aturan)
    if (sh.getConditionalFormatRules().length === 0) {
      const rules = [];
      const addRule = function (col, formula, bg) {
        rules.push(SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied(formula).setBackground(bg)
          .setRanges([sh.getRange(2, col, MAX_ROWS, 1)]).build());
      };
      const sw = have.indexOf('Status Web') + 1;
      const swL = colLetter_(sw), tlL = colLetter_(tlCol);
      if (name === SHEET.SUBJECT && sw > 0) {
        addRule(sw, '=ISNUMBER(SEARCH("cek gel",' + swL + '2))', '#FFF1C2');
        addRule(sw, '=' + swL + '2="Cadangan"', '#E5E7EB');
        addRule(sw, '=LEFT(' + swL + '2,5)="Layak"', '#D5F0DF');
        const sp = have.indexOf('Status peserta') + 1;
        if (sp > 0) addRule(sp, '=' + colLetter_(sp) + '2="Non-mahasiswa"', '#E3F0FB');
      }
      if (tlCol > 0) {
        addRule(tlCol, '=OR(' + tlL + '2="Hadir",' + tlL + '2="Diterima")', '#D5F0DF');
        addRule(tlCol, '=OR(' + tlL + '2="Terjadwal",' + tlL + '2="Wawancara terjadwal")', '#DCEBFA');
        addRule(tlCol, '=OR(' + tlL + '2="Batal",' + tlL + '2="Tidak hadir",' + tlL + '2="Tidak lanjut")', '#F8D7D7');
      }
      sh.setConditionalFormatRules(rules);
    }
  }
  return sh;
}

function colLetter_(n) { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }

function ensureConfig_(ss) {
  let sh = ss.getSheetByName(SHEET.CFG);
  if (!sh) sh = ss.insertSheet(SHEET.CFG);
  if (sh.getLastRow() < 1 || String(sh.getRange(1, 1).getValue()).trim() === '') {
    sh.getRange(1, 1, 1, 3).setValues([['Kunci', 'Nilai', 'Keterangan']])
      .setFontWeight('bold').setBackground('#0B2A4A').setFontColor('#FFFFFF');
  }
  const existing = {};
  if (sh.getLastRow() > 1) {
    sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach(function (r, i) {
      const key = String(r[0] || '').trim();
      if (key) existing[key] = { row: i + 2, value: r[1] };
    });
  }
  CFG_DEFAULTS.forEach(function (r, i) {
    const current = existing[r[0]];
    if (current) {
      const migration = CFG_DATE_MIGRATIONS[r[0]];
      if (migration) {
        const currentDate = current.value instanceof Date
          ? Utilities.formatDate(current.value, TZ, 'yyyy-MM-dd')
          : String(current.value).slice(0, 10);
        if (currentDate === migration[0]) {
          sh.getRange(current.row, 2)
            .setValue(new Date(migration[1] + 'T00:00:00'))
            .setNumberFormat('yyyy-mm-dd');
        }
      }
      return;
    }
    const row = sh.getLastRow() + 1;
    const isDate = /^\d{4}-\d{2}-\d{2}$/.test(String(r[1]));
    const val = isDate ? new Date(r[1] + 'T00:00:00') : r[1];
    sh.getRange(row, 1, 1, 3).setValues([[r[0], val, r[2]]]);
    sh.getRange(row, 2).setBackground('#FFFBD6').setFontColor('#0000FF').setHorizontalAlignment('center');
    if (isDate) sh.getRange(row, 2).setNumberFormat('yyyy-mm-dd');
  });
  sh.setColumnWidth(1, 200); sh.setColumnWidth(2, 110); sh.setColumnWidth(3, 700);
}

function ensureRekap_(ss) {
  if (ss.getSheetByName(SHEET.REKAP)) return;             // jangan menimpa Rekap yang sudah ada
  const sh = ss.insertSheet(SHEET.REKAP);
  sh.setHiddenGridlines(true);
  writeRekapCells_(sh, REKAP);
  sh.setColumnWidth(1, 360);
  for (let c = 2; c <= 6; c++) sh.setColumnWidth(c, 105);
  sh.setColumnWidth(7, 24); sh.setColumnWidth(8, 300); sh.setColumnWidth(9, 80);
}

/** Rekap lama (tanpa panel "Profil subject"): tambahkan panel dan perbarui label kode status_mhs. */
function ensureRekapProfil_(ss) {
  const sh = ss.getSheetByName(SHEET.REKAP);
  if (!sh) return;
  if (String(sh.getRange('A25').getValue()).indexOf('status_mhs') === 0) sh.getRange('A25').setValue(REKAP.filter(function (c) { return c[0] === 'A25'; })[0][1]);
  if (String(sh.getRange('H4').getValue()).trim() !== '') return;
  writeRekapCells_(sh, REKAP.filter(function (c) { return /^[HI]\d+$/.test(c[0]); }));
  sh.setColumnWidth(7, 24); sh.setColumnWidth(8, 300); sh.setColumnWidth(9, 80);
}

function writeRekapCells_(sh, cells) {
  cells.forEach(function (c) {
    const cell = sh.getRange(c[0]);
    const v = c[1];
    if (typeof v === 'string' && v.charAt(0) === '=') cell.setFormula(v); else cell.setValue(v);
    switch (c[2]) {
      case 'title': cell.setFontSize(14).setFontWeight('bold').setFontColor('#0B2A4A'); break;
      case 'note': cell.setFontStyle('italic').setFontColor('#5B6770').setFontSize(9); break;
      case 'h': cell.setFontWeight('bold').setBackground('#0B2A4A').setFontColor('#FFFFFF'); break;
      case 'tot': cell.setFontWeight('bold').setBackground('#EEF3F8'); break;
      case 'date': cell.setNumberFormat('dd mmm yyyy'); break;
    }
    if (c[2] === 'num' || c[2] === 'day') cell.setHorizontalAlignment('center');
  });
}

function ensureInfo_(ss) {
  if (ss.getSheetByName(SHEET.INFO)) return;
  const sh = ss.insertSheet(SHEET.INFO, 0);
  const lines = [
    ['Penerima data pendaftaran web — Penelitian Cybersickness VR'],
    ['Diisi otomatis oleh Code.gs dari formulir index.html. Jangan ubah teks header di tab Subject/Asisten.'],
    [''],
    ['1. Extensions → Apps Script → tempel Code.gs → jalankan setup().'],
    ['2. Deploy → New deployment → Web app → Execute as: Me · Access: Anyone → salin URL /exec.'],
    ['3. Tempel URL ke CONFIG.ENDPOINT di index.html (dan samakan CONFIG.FORM_KEY dengan tab Konfigurasi).'],
    ['4. Uji: menu Riset VR → Uji kirim. Hapus: Riset VR → Hapus data uji.'],
    ['5. Setelah mengubah Code.gs: Deploy → Manage deployments → Edit → New version.'],
    [''],
    ['Header biru = diisi server · header kuning = diisi peneliti · sel kuning di Konfigurasi = boleh diubah.'],
    ['Jawaban eksklusi (kesehatan, usia, dll.) tidak disimpan; hanya dicatat anonim di Tolak_Anonim.']
  ];
  sh.getRange(1, 1, lines.length, 1).setValues(lines);
  sh.getRange(1, 1).setFontSize(14).setFontWeight('bold').setFontColor('#0B2A4A');
  sh.setColumnWidth(1, 820);
  sh.setHiddenGridlines(true);
}

// ----------------------------------------------------------------------------
//  Uji dari editor (menu Riset VR)
// ----------------------------------------------------------------------------

function ujiPayloadDasar_() {
  const cfg = getCfg_();
  const rnd = String(Math.floor(1000000 + Math.random() * 8999999));
  const t = new Date(Date.now() + 7 * 86400000);
  const d1 = Utilities.formatDate(t, TZ, 'yyyy-MM-dd');
  return { key: cfg.FORM_KEY, hp: '', elapsed: 999999, wa: '62812' + rnd, email: 'uji@example.com', catatan: 'data uji', _d1: d1 };
}

function ujiSubject() {
  const b = ujiPayloadDasar_();
  const out = route_({
    type: 'subject', key: b.key, hp: '', elapsed: b.elapsed,
    nama: '[UJI] Subjek Contoh', jk: 'L', usia: 19, status_peserta: 'Mahasiswa', kampus_mhs: 'Contoh - Teknik', nim: '',
    wa: b.wa, email: b.email, lokasi: ['YK'], bb: 62, tb: 170,
    epilepsi: 'Tidak ada', depresi: 'Tidak ada', vestibular: 'Tidak', trauma: 'Tidak', penglihatan: 'Tidak', terapi: 'Tidak',
    alergi_gel: 'Tidak', rekening: 'E-wallet', ic_versi: 'Ringkas', ic_baca: true, protokol_setuju: true, efek_paham: true,
    tanggal: [b._d1], jam: ['08.00–11.00'], catatan: b.catatan
  });
  Logger.log(JSON.stringify(out));
  return out;
}

function ujiSubjectNonMhs() {
  const b = ujiPayloadDasar_();
  const out = route_({
    type: 'subject', key: b.key, hp: '', elapsed: b.elapsed,
    nama: '[UJI] Subjek Non-mahasiswa', jk: 'P', usia: 22, status_peserta: 'Non-mahasiswa', pekerjaan: 'Bekerja', instansi: 'Contoh Usaha',
    wa: b.wa, email: b.email, lokasi: ['BYL'], bb: 55, tb: 160,
    epilepsi: 'Tidak ada', depresi: 'Tidak ada', vestibular: 'Tidak', trauma: 'Tidak', penglihatan: 'Tidak', terapi: 'Tidak',
    alergi_gel: 'Tidak', hamil: 'Tidak', jilbab: 'X', rekening: 'Keduanya', ic_versi: 'Ringkas', ic_baca: true, protokol_setuju: true, efek_paham: true,
    tanggal: [b._d1], jam: ['08.00–11.00'], catatan: b.catatan
  });
  Logger.log(JSON.stringify(out));
  return out;
}

function ujiAsisten() {
  const b = ujiPayloadDasar_();
  const out = route_({
    type: 'asisten', key: b.key, hp: '', elapsed: b.elapsed,
    nama: '[UJI] Asisten Contoh', jk: 'P', usia: 24, wa: b.wa, email: b.email, domisili: 'Yogyakarta',
    pendidikan: 'S1', status_studi: 'Lulus', institusi: 'Contoh - Keperawatan',
    keahlian: ['Keperawatan / klinis', 'Penanganan pusing & mual'], keahlian_lain: '', pengalaman: 'data uji',
    boyolali: 'Ya', moda: 'KRL', honor: 'Sesuai RAB penelitian', honor_catatan: '', protokol_setuju: true,
    tgl_wawancara: [b._d1], jam_wawancara: ['13.00–16.00'], tgl_tugas: [b._d1], catatan: b.catatan
  });
  Logger.log(JSON.stringify(out));
  return out;
}

function hapusDataUji() {
  let n = 0;
  [SHEET.SUBJECT, SHEET.ASISTEN].forEach(function (name) {
    const sh = ss_().getSheetByName(name);
    if (!sh || sh.getLastRow() < 2) return;
    const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
    const c = head.indexOf('Nama') + 1;
    const vals = sh.getRange(2, c, sh.getLastRow() - 1, 1).getValues();
    for (let i = vals.length - 1; i >= 0; i--) {
      if (String(vals[i][0]).indexOf('[UJI]') === 0) { sh.deleteRow(i + 2); n++; }
    }
  });
  Logger.log('Baris uji dihapus: ' + n);
  return n;
}
