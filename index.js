import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
} from '@whiskeysockets/baileys';
import qrcode from 'qrcode-terminal';
import pino from 'pino';
import cron from 'node-cron';

const SHEET_URL = 'GANTI_DENGAN_URL_APPS_SCRIPT_ANDA';
const TIMEZONE = 'Asia/Jakarta';

const remindedH1 = new Set();

const BULAN_MAP = {
  jan: 0, januari: 0,
  feb: 1, februari: 1,
  mar: 2, maret: 2,
  apr: 3, april: 3,
  mei: 4,
  jun: 5, juni: 5,
  jul: 6, juli: 6,
  agu: 7, agust: 7, agustus: 7,
  sep: 8, sept: 8, september: 8,
  okt: 9, oktober: 9,
  nov: 10, november: 10,
  des: 11, desember: 11,
};

const HARI_MAP = {
  minggu: 0, ahad: 0,
  senin: 1,
  selasa: 2,
  rabu: 3,
  kamis: 4,
  jumat: 5, "jum'at": 5,
  sabtu: 6,
};

// Helper request ke Google Sheets
async function fetchSheet(options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(SHEET_URL, { ...options, signal: controller.signal });
    return await res.json();
  } finally {
    clearTimeout(timeout);
  }
}

// Helper: Parser tanggal bahasa Indonesia super fleksibel
function parseDeadline(input) {
  if (!input) return 'Belum ditentukan';
  const raw = input.trim();
  const lower = raw.toLowerCase();

  // Ekstrak jam (misal: 14:00, 14.30, jam 9) — default 23:59
  let hh = '23';
  let mm = '59';
  const timeMatch = lower.match(/(\d{1,2})[:.](\d{2})/);
  if (timeMatch) {
    hh = String(timeMatch[1]).padStart(2, '0');
    mm = timeMatch[2];
  } else {
    const jamMatch = lower.match(/jam\s+(\d{1,2})/);
    if (jamMatch) {
      hh = String(jamMatch[1]).padStart(2, '0');
      mm = '00';
    }
  }

  const nowWIB = new Date(new Date().toLocaleString('en-US', { timeZone: TIMEZONE }));
  const fmt = (d) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day} ${hh}:${mm}`;
  };

  // 1. Cek "hari ini", "besok", "lusa"
  if (lower.includes('hari ini') || lower.includes('hr ini')) {
    return fmt(nowWIB);
  }
  if (lower.includes('besok')) {
    nowWIB.setDate(nowWIB.getDate() + 1);
    return fmt(nowWIB);
  }
  if (lower.includes('lusa')) {
    nowWIB.setDate(nowWIB.getDate() + 2);
    return fmt(nowWIB);
  }

  // 2. Cek format "[hari] <tanggal> <nama bulan> [tahun]" (misal: "selasa 12 desember 2026")
  const textDateMatch = lower.match(/(\d{1,2})\s+([a-z]+)(?:\s+(\d{4}))?/);
  if (textDateMatch && BULAN_MAP[textDateMatch[2]] !== undefined) {
    const d = Number(textDateMatch[1]);
    const m = BULAN_MAP[textDateMatch[2]];
    const y = textDateMatch[3] ? Number(textDateMatch[3]) : nowWIB.getFullYear();
    return fmt(new Date(y, m, d));
  }

  // 3. Cek format "DD/MM[/YYYY]" atau "DD-MM[-YYYY]"
  const dmMatch = lower.match(/(\d{1,2})[/-](\d{1,2})(?:[/-](\d{4}))?/);
  if (dmMatch) {
    const d = Number(dmMatch[1]);
    const m = Number(dmMatch[2]) - 1;
    const y = dmMatch[3] ? Number(dmMatch[3]) : nowWIB.getFullYear();
    return fmt(new Date(y, m, d));
  }

  // 4. Cek nama hari saja (misal: "selasa 15:00" atau "jumat")
  for (const [namaHari, targetDay] of Object.entries(HARI_MAP)) {
    if (lower.includes(namaHari)) {
      const currentDay = nowWIB.getDay();
      let diff = targetDay - currentDay;
      if (diff <= 0) diff += 7; // otomatis ke minggu depan jika hari sudah lewat/sama
      nowWIB.setDate(nowWIB.getDate() + diff);
      return fmt(nowWIB);
    }
  }

  return raw;
}

// Helper: Ubah YYYY-MM-DD HH:mm jadi teks ramah + badge countdown
function formatCountdown(deadlineStr) {
  if (!deadlineStr || !/^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(String(deadlineStr))) {
    return { badge: '⚪', label: deadlineStr || 'Tanpa deadline', dateText: '' };
  }
  const target = new Date(String(deadlineStr).replace(' ', 'T') + ':00+07:00');
  const now = new Date();
  const diffMs = target - now;
  const diffHours = diffMs / (1000 * 60 * 60);

  const dateText = target.toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: TIMEZONE,
  });
  const timeText = String(deadlineStr).split(' ')[1];

  if (diffMs < 0) {
    return { badge: '🔴', label: 'TERLAMBAT!', dateText: `${dateText}, ${timeText}` };
  }
  if (diffHours < 1) {
    const mins = Math.max(1, Math.round(diffMs / 60000));
    return { badge: '🔴', label: `${mins} menit lagi`, dateText: `${dateText}, ${timeText}` };
  }
  if (diffHours < 24) {
    return { badge: diffHours < 6 ? '🔴' : '🟡', label: `${Math.round(diffHours)} jam lagi`, dateText: `${dateText}, ${timeText}` };
  }
  const days = Math.floor(diffHours / 24);
  return { badge: days <= 2 ? '🟡' : '🟢', label: `${days} hari lagi`, dateText: `${dateText}, ${timeText}` };
}

// Helper format list rapi & menarik untuk layar HP
function formatList(tasks) {
  return tasks
    .map((t) => {
      const cd = formatCountdown(t.deadline);
      let text = `${cd.badge} *#${t.id}. ${t.tugas}*`;
      if (cd.dateText) {
        text += `\n🕒 ${cd.dateText} (_${cd.label}_)`;
      } else {
        text += `\n🕒 ${cd.label}`;
      }
      if (t.link) text += `\n🔗 ${t.link}`;
      return text;
    })
    .join('\n\n');
}

async function startBot() {
  const { state, saveCreds } = await useMultiFileAuthState('./session');
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    version,
    auth: state,
    logger: pino({ level: 'silent' }),
    keepAliveIntervalMs: 30000,
    connectTimeoutMs: 60000,
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', ({ connection, lastDisconnect, qr }) => {
    if (qr) {
      console.log('📱 Scan QR Code di bawah ini:');
      qrcode.generate(qr, { small: true });
    }
    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode;
      const shouldReconnect = code !== DisconnectReason.loggedOut;
      console.log(`⚠️ Koneksi terputus (kode: ${code}). Reconnect: ${shouldReconnect}`);
      if (shouldReconnect) setTimeout(startBot, 3000);
    } else if (connection === 'open') {
      console.log('✅ Bot WhatsApp Tugas v4.0 siap digunakan!');
    }
  });

  const react = async (msg, emoji) => {
    try {
      await sock.sendMessage(msg.key.remoteJid, { react: { text: emoji, key: msg.key } });
    } catch {}
  };

  sock.ev.on('messages.upsert', async ({ messages }) => {
    const msg = messages[0];
    if (!msg.message || msg.key.fromMe) return;

    const from = msg.key.remoteJid;
    const text = (
      msg.message.conversation ||
      msg.message.extendedTextMessage?.text ||
      ''
    ).trim();

    if (!text.startsWith('!')) return;

    const firstSpace = text.indexOf(' ');
    const cmd = (firstSpace === -1 ? text : text.slice(0, firstSpace)).toLowerCase();
    const args = firstSpace === -1 ? '' : text.slice(firstSpace + 1).trim();

    try {
      // 1. MENU (!m / !menu / !help)
      if (cmd === '!m' || cmd === '!menu' || cmd === '!help') {
        const menuText =
          `*✨ MENU BOT TUGAS*\n\n` +

          `*➕ Tambah Tugas*\n` +
          `!t <tugas> | <waktu> | <link>\n` +
          `_Contoh: !t Makalah | selasa 22 des 2026 14:00_\n` +
          `_Bisa pakai: besok, lusa, senin, 20 des, 20/12_\n\n` +

          `*📋 Lihat Checklist*\n` +
          `!l  — semua tugas\n` +
          `!today  — deadline hari ini\n` +
          `!besok  — deadline besok\n\n` +

          `*🔍 Detail & Link*\n` +
          `!d <ID>\n\n` +

          `*✏️ Edit Tugas*\n` +
          `!e <ID> | <tugas baru> | <waktu baru>\n\n` +

          `*✅ Tandai Selesai*\n` +
          `!s <ID>  _(banyak: !s 1 2 3)_\n\n` +

          `*🗑️ Hapus Tugas*\n` +
          `!h <ID>  _(banyak: !h 1 2)_\n\n` +

          `_🔴 Mendesak/Telat  🟡 Dekat  🟢 Aman_`;

        await sock.sendMessage(from, { text: menuText }, { quoted: msg });
      }

      // 2. TAMBAH (!t / !tambah)
      else if (cmd === '!t' || cmd === '!tambah') {
        if (!args) {
          return await sock.sendMessage(
            from,
            {
              text:
                `*Format Tambah Tugas*\n` +
                `!t <tugas> | <waktu> | <link>\n\n` +
                `_Contoh: !t Tugas PBO | jumat 23:59_`,
            },
            { quoted: msg }
          );
        }

        await react(msg, '⏳');
        const parts = args.split('|').map((p) => p.trim());
        const tugas = parts[0];
        let deadlineRaw = parts[1] || '';
        let link = parts[2] || '';

        if (!link && /^https?:\/\//i.test(deadlineRaw)) {
          link = deadlineRaw;
          deadlineRaw = '';
        }

        const deadline = parseDeadline(deadlineRaw);
        const cd = formatCountdown(deadline);

        const json = await fetchSheet({
          method: 'POST',
          body: JSON.stringify({ action: 'add', tugas, deadline, groupId: from, link: link || '-' }),
        });

        await react(msg, '✅');
        await sock.sendMessage(
          from,
          {
            text:
              `*✅ TUGAS DISIMPAN (#${json.id})*\n\n` +
              `*${tugas}*\n` +
              `🕒 ${cd.dateText || deadline}` +
              (cd.dateText ? ` (_${cd.label}_)` : '') +
              (link ? `\n🔗 ${link}` : ''),
          },
          { quoted: msg }
        );
      }

      // 3. EDIT (!e / !edit)
      else if (cmd === '!e' || cmd === '!edit') {
        const parts = args.split('|').map((p) => p.trim());
        const id = parts[0];
        if (!id || parts.length < 2) {
          return await sock.sendMessage(
            from,
            { text: '*Format Edit*\n!e <ID> | <tugas baru> | <waktu baru>\n_Contoh: !e 1 | Makalah Revisi | rabu 23:59_' },
            { quoted: msg }
          );
        }
        await react(msg, '⏳');
        const tugas = parts[1] || undefined;
        const deadline = parts[2] ? parseDeadline(parts[2]) : undefined;
        const link = parts[3] !== undefined ? parts[3] : undefined;

        const json = await fetchSheet({
          method: 'POST',
          body: JSON.stringify({ action: 'edit', id, tugas, deadline, link }),
        });

        if (json.ok) {
          await react(msg, '✏️');
          await sock.sendMessage(from, { text: `✏️ Tugas *#${id}* berhasil diperbarui!` }, { quoted: msg });
        } else {
          await react(msg, '❌');
          await sock.sendMessage(from, { text: `❌ Tugas *#${id}* tidak ditemukan.` }, { quoted: msg });
        }
      }

      // 4. LIST (!l / !list)
      else if (cmd === '!l' || cmd === '!list') {
        await react(msg, '⏳');
        const allTasks = await fetchSheet();
        const groupTasks = allTasks.filter((t) => t.groupId === from);

        await react(msg, '✅');
        if (!groupTasks.length) {
          return await sock.sendMessage(
            from,
            { text: '🎉 *Bersih!* Tidak ada tugas yang belum selesai.' },
            { quoted: msg }
          );
        }

        await sock.sendMessage(
          from,
          {
            text:
              `*📋 DAFTAR TUGAS (${groupTasks.length})*\n\n` +
              `${formatList(groupTasks)}\n\n` +
              `_Ketik *!s <ID>* jika sudah selesai._`,
          },
          { quoted: msg }
        );
      }

      // 5. FILTER HARI INI (!today) & BESOK (!besok)
      else if (cmd === '!today' || cmd === '!besok') {
        await react(msg, '⏳');
        const allTasks = await fetchSheet();
        const target = new Date(new Date().toLocaleString('en-US', { timeZone: TIMEZONE }));
        if (cmd === '!besok') target.setDate(target.getDate() + 1);
        const ymd = `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}-${String(target.getDate()).padStart(2, '0')}`;

        const filtered = allTasks.filter(
          (t) => t.groupId === from && String(t.deadline || '').startsWith(ymd)
        );

        await react(msg, '✅');
        const label = cmd === '!today' ? 'HARI INI' : 'BESOK';
        if (!filtered.length) {
          return await sock.sendMessage(
            from,
            { text: `🎉 Tidak ada deadline tugas untuk *${label}*.` },
            { quoted: msg }
          );
        }

        await sock.sendMessage(
          from,
          {
            text:
              `*📅 DEADLINE ${label} (${filtered.length})*\n\n` +
              `${formatList(filtered)}`,
          },
          { quoted: msg }
        );
      }

      // 6. DETAIL (!d / !detail)
      else if (cmd === '!d' || cmd === '!detail') {
        const id = args.trim();
        if (!id) {
          return await sock.sendMessage(from, { text: 'Contoh: *!d 1*' }, { quoted: msg });
        }
        await react(msg, '⏳');
        const allTasks = await fetchSheet();
        const task = allTasks.find((t) => String(t.id) === id && t.groupId === from);

        if (!task) {
          await react(msg, '❌');
          return await sock.sendMessage(
            from,
            { text: `❌ Tugas *#${id}* tidak ditemukan atau sudah selesai.` },
            { quoted: msg }
          );
        }

        const cd = formatCountdown(task.deadline);
        await react(msg, '✅');
        await sock.sendMessage(
          from,
          {
            text:
              `${cd.badge} *DETAIL TUGAS #${task.id}*\n\n` +
              `*Tugas:*\n${task.tugas}\n\n` +
              `*Deadline:*\n${cd.dateText || task.deadline || 'Belum ditentukan'}` +
              (cd.dateText ? `\n_${cd.label}_` : '') +
              `\n\n*Link Kumpul:*\n${task.link || 'Tidak ada'}`,
          },
          { quoted: msg }
        );
      }

      // 7. SELESAI (!s / !selesai)
      else if (cmd === '!s' || cmd === '!selesai') {
        const ids = args.split(/[\s,]+/).filter(Boolean);
        if (!ids.length) {
          return await sock.sendMessage(from, { text: 'Contoh: *!s 1* atau *!s 1 2*' }, { quoted: msg });
        }
        await react(msg, '⏳');
        const json = await fetchSheet({
          method: 'POST',
          body: JSON.stringify({ action: 'done', ids }),
        });

        if (json.ok) {
          await react(msg, '🎉');
          await sock.sendMessage(
            from,
            { text: `☑️ Tugas *#${json.updated.join(', #')}* ditandai *Selesai*!` },
            { quoted: msg }
          );
        } else {
          await react(msg, '❌');
          await sock.sendMessage(from, { text: `❌ ID tugas tidak ditemukan.` }, { quoted: msg });
        }
      }

      // 8. HAPUS (!h / !hapus)
      else if (cmd === '!h' || cmd === '!hapus') {
        const ids = args.split(/[\s,]+/).filter(Boolean);
        if (!ids.length) {
          return await sock.sendMessage(from, { text: 'Contoh: *!h 1* atau *!h 1 2*' }, { quoted: msg });
        }
        await react(msg, '⏳');
        const json = await fetchSheet({
          method: 'POST',
          body: JSON.stringify({ action: 'delete', ids }),
        });

        if (json.ok) {
          await react(msg, '🗑️');
          await sock.sendMessage(
            from,
            { text: `🗑️ Tugas *#${json.deleted.join(', #')}* berhasil dihapus.` },
            { quoted: msg }
          );
        } else {
          await react(msg, '❌');
          await sock.sendMessage(from, { text: `❌ ID tugas tidak ditemukan.` }, { quoted: msg });
        }
      }
    } catch (err) {
      console.error('Error memproses pesan:', err);
      await react(msg, '⚠️');
      await sock.sendMessage(
        from,
        { text: '⚠️ Gagal terhubung ke Google Sheets. Coba beberapa saat lagi.' },
        { quoted: msg }
      );
    }
  });

  // ⏰ PENGINGAT 1: Setiap jam 07:00 WIB pagi
  cron.schedule(
    '0 7 * * *',
    async () => {
      try {
        const list = await fetchSheet();
        const byGroup = {};
        for (const t of list) {
          if (!byGroup[t.groupId]) byGroup[t.groupId] = [];
          byGroup[t.groupId].push(t);
        }
        for (const [groupId, items] of Object.entries(byGroup)) {
          await sock.sendMessage(groupId, {
            text:
              `*🌅 PENGINGAT TUGAS PAGI (${items.length})*\n\n` +
              `${formatList(items)}\n\n` +
              `_Ketik *!s <ID>* jika sudah dikerjakan._`,
          });
        }
      } catch (err) {
        console.error('Error cron pagi:', err);
      }
    },
    { timezone: TIMEZONE }
  );

  // ⏰ PENGINGAT 2: H-1 Jam sebelum deadline
  cron.schedule(
    '* * * * *',
    async () => {
      try {
        const list = await fetchSheet();
        const now = new Date();

        for (const t of list) {
          if (!t.deadline || !/^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(String(t.deadline))) continue;
          const key = `${t.id}-${t.deadline}`;
          if (remindedH1.has(key)) continue;

          const deadlineDate = new Date(String(t.deadline).replace(' ', 'T') + ':00+07:00');
          const diffMinutes = (deadlineDate - now) / 60000;

          if (diffMinutes > 0 && diffMinutes <= 60) {
            remindedH1.add(key);
            const cd = formatCountdown(t.deadline);
            await sock.sendMessage(t.groupId, {
              text:
                `🚨 *PENGINGAT H-1 JAM!*\n\n` +
                `*#${t.id}. ${t.tugas}*\n` +
                `🕒 ${cd.dateText}\n` +
                (t.link ? `🔗 ${t.link}\n` : '') +
                `\n_Segera kumpulkan & ketik *!s ${t.id}*._`,
            });
          }
        }
      } catch {}
    },
    { timezone: TIMEZONE }
  );
}

process.on('unhandledRejection', (err) => {
  console.error('⚠️ Unhandled Rejection:', err?.message || err);
});
process.on('uncaughtException', (err) => {
  console.error('⚠️ Uncaught Exception:', err?.message || err);
});

startBot();
