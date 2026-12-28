import { APP_ROLES, AppRole, OpnameListData, WplWorkItem } from '@app/shared';
import {
  BotAdminActor,
  BotTelegramBindingItem
} from '../../apiClient.js';
import {
  buildAdminMenuKeyboard,
  buildAdminPhoneUsersKeyboard,
  buildAdminSectionNavKeyboard,
  buildAdminTelegramUserDetailKeyboard,
  buildAdminTelegramUsersKeyboard,
  buildMainMenuKeyboard,
  buildPendingTelegramKeyboard
} from '../../views/keyboards.js';
import { BotFlowContext } from '../flowContext.js';

export function isAdminBotCommand(rawText: string): boolean {
  const head = rawText.trim().split(/\s+/)[0]?.toLowerCase().split('@')[0] ?? '';
  return (
    head === '/admin' ||
    head === '!admin' ||
    head === 'admin' ||
    head === 'menu:admin' ||
    head.startsWith('admin:') ||
    head.startsWith('adm:')
  );
}

function resolveAdminActor(ctx: BotFlowContext): {
  actor: BotAdminActor;
  selfTelegramId?: string | undefined;
  selfPhoneId?: string | undefined;
} {
  const channel =
    ctx.envelope.channel ?? (ctx.envelope.rawFrom.startsWith('tg:') ? 'telegram' : 'whatsapp');
  if (channel === 'telegram') {
    const actorId =
      ctx.binding.telegramUserId ||
      ctx.envelope.telegramUserId ||
      ctx.envelope.rawFrom.replace(/^tg:/, '');
    return {
      actor: { channel: 'telegram', actorId },
      selfTelegramId: actorId
    };
  }
  const actorId = ctx.binding.phoneE164 || ctx.envelope.resolvedPhone || '';
  return {
    actor: { channel: 'whatsapp', actorId },
    selfPhoneId: actorId
  };
}

function roleDefaultsForApproval(role: AppRole): { allowOpname: boolean; allowWpl: boolean } {
  if (role === 'admin') return { allowOpname: true, allowWpl: true };
  if (role === 'gudang') return { allowOpname: true, allowWpl: false };
  if (role === 'teknisi') return { allowOpname: false, allowWpl: true };
  return { allowOpname: false, allowWpl: false };
}

function renderTelegramUserDetailText(
  target: BotTelegramBindingItem,
  banner?: string
): string {
  const lines: string[] = [];
  if (banner) {
    lines.push(banner, '');
  }
  lines.push(
    '👤 *Detail Operator Telegram*',
    `Nama      : *${target.operatorName}*`,
    `Username  : ${target.username ? `@${target.username}` : '-'}`,
    `ID        : \`${target.telegramUserId}\``,
    `Status    : ${target.active ? '🟢 Aktif' : '🔴 Nonaktif'}`,
    `Role      : *${target.role}*`,
    `Izin Opname: ${target.allowOpname ? '✅ Ya' : '❌ Tidak'}`,
    `Izin WPL  : ${target.allowWpl ? '✅ Ya' : '❌ Tidak'}`,
    `Diubah oleh: ${target.boundBy}`
  );
  return lines.join('\n');
}

async function renderPendingList(
  ctx: BotFlowContext,
  actor: BotAdminActor,
  banner?: string
): Promise<void> {
  if (!ctx.apiClient.adminListPendingTelegram) {
    await ctx.transport.sendText(
      ctx.envelope.rawFrom,
      '❌ Endpoint Admin Telegram pending belum tersedia.',
      { buttons: buildAdminMenuKeyboard(ctx.miniAppUrl) }
    );
    return;
  }

  const res = await ctx.apiClient.adminListPendingTelegram(actor);
  if (!res.ok || !res.data) {
    await ctx.transport.sendText(
      ctx.envelope.rawFrom,
      `❌ Gagal mengambil antrean Telegram pending: ${res.error?.message ?? 'Error API.'}`,
      { buttons: buildAdminMenuKeyboard(ctx.miniAppUrl) }
    );
    return;
  }

  const pending = res.data;
  const lines: string[] = [];
  if (banner) {
    lines.push(banner, '');
  }

  if (pending.length === 0) {
    lines.push('✅ *Antrean Persetujuan Telegram Kosong*', 'Belum ada pengguna baru yang menunggu persetujuan.');
    await ctx.transport.sendText(ctx.envelope.rawFrom, lines.join('\n'), {
      buttons: buildAdminSectionNavKeyboard('admin:pending')
    });
    return;
  }

  lines.push(`⏳ *Antrean Pengguna Telegram (${pending.length} menunggu)*`, '');
  pending.slice(0, 5).forEach((p, idx) => {
    const uname = p.username ? ` (@${p.username})` : '';
    lines.push(`${idx + 1}. *${p.displayName || 'Tanpa Nama'}*${uname}`);
    lines.push(`   ID: \`${p.telegramUserId}\` · Terlihat: ${p.updatedAt}`);
  });
  if (pending.length > 5) {
    lines.push('', `_Menampilkan 5 teratas dari ${pending.length} permintaan._`);
  }

  await ctx.transport.sendText(ctx.envelope.rawFrom, lines.join('\n'), {
    buttons: buildPendingTelegramKeyboard(pending)
  });
}

async function renderTelegramUsersList(
  ctx: BotFlowContext,
  actor: BotAdminActor,
  banner?: string
): Promise<void> {
  if (!ctx.apiClient.adminListTelegramBindings) {
    await ctx.transport.sendText(
      ctx.envelope.rawFrom,
      '❌ Endpoint daftar operator Telegram belum tersedia.',
      { buttons: buildAdminMenuKeyboard(ctx.miniAppUrl) }
    );
    return;
  }

  const res = await ctx.apiClient.adminListTelegramBindings(actor);
  if (!res.ok || !res.data) {
    await ctx.transport.sendText(
      ctx.envelope.rawFrom,
      `❌ Gagal mengambil operator Telegram: ${res.error?.message ?? 'Error API.'}`,
      { buttons: buildAdminMenuKeyboard(ctx.miniAppUrl) }
    );
    return;
  }

  const list = res.data;
  const lines: string[] = [];
  if (banner) lines.push(banner, '');
  lines.push(`👥 *Operator Telegram (${list.length} terdaftar)*`, '');

  if (list.length === 0) {
    lines.push('Belum ada operator Telegram terdaftar.');
    await ctx.transport.sendText(ctx.envelope.rawFrom, lines.join('\n'), {
      buttons: buildAdminSectionNavKeyboard('admin:tg_users')
    });
    return;
  }

  list.slice(0, 10).forEach((b, idx) => {
    const perms = `${b.allowOpname ? 'Opname ' : ''}${b.allowWpl ? 'WPL' : ''}`.trim() || '-';
    lines.push(
      `${idx + 1}. ${b.active ? '🟢' : '🔴'} *${b.operatorName}* (${b.role}) · ${perms} · \`${b.telegramUserId}\``
    );
  });
  lines.push('', '_Ketuk nama operator di bawah untuk ubah status, role, atau izin modul:_');

  await ctx.transport.sendText(ctx.envelope.rawFrom, lines.join('\n'), {
    buttons: buildAdminTelegramUsersKeyboard(list)
  });
}

async function renderPhoneUsersList(
  ctx: BotFlowContext,
  actor: BotAdminActor,
  selfPhoneId?: string,
  banner?: string
): Promise<void> {
  if (!ctx.apiClient.adminListPhoneBindings) {
    await ctx.transport.sendText(
      ctx.envelope.rawFrom,
      '❌ Endpoint daftar operator WhatsApp belum tersedia.',
      { buttons: buildAdminMenuKeyboard(ctx.miniAppUrl) }
    );
    return;
  }

  const res = await ctx.apiClient.adminListPhoneBindings(actor);
  if (!res.ok || !res.data) {
    await ctx.transport.sendText(
      ctx.envelope.rawFrom,
      `❌ Gagal mengambil operator WhatsApp: ${res.error?.message ?? 'Error API.'}`,
      { buttons: buildAdminMenuKeyboard(ctx.miniAppUrl) }
    );
    return;
  }

  const { bindings, pendingLids } = res.data;
  const lines: string[] = [];
  if (banner) lines.push(banner, '');
  lines.push(`📱 *Operator WhatsApp (${bindings.length} terdaftar)*`, '');

  if (bindings.length === 0) {
    lines.push('Belum ada nomor WhatsApp terdaftar.');
  } else {
    bindings.slice(0, 10).forEach((b, idx) => {
      const perms = `${b.allowOpname ? 'Opname ' : ''}${b.allowWpl ? 'WPL' : ''}`.trim() || '-';
      lines.push(
        `${idx + 1}. ${b.active ? '🟢' : '🔴'} *${b.operatorName}* (${b.role}) · ${perms} · \`${b.phoneE164}\``
      );
    });
  }

  if (pendingLids.length > 0) {
    lines.push('', `💡 LID WA menunggu ditautkan: *${pendingLids.length}* (tautkan via Web \`/admin\`).`);
  }
  lines.push('', '_Ketuk operator di bawah untuk toggle Aktif/Nonaktif:_');

  await ctx.transport.sendText(ctx.envelope.rawFrom, lines.join('\n'), {
    buttons: buildAdminPhoneUsersKeyboard(bindings, selfPhoneId)
  });
}

export async function handleAdminBotAction(
  ctx: BotFlowContext,
  rawText: string
): Promise<boolean> {
  if (!isAdminBotCommand(rawText)) {
    return false;
  }

  if (ctx.binding.role !== 'admin') {
    await ctx.transport.sendText(
      ctx.envelope.rawFrom,
      '⛔ Menu ini khusus untuk pengguna dengan role *admin*.',
      { buttons: buildMainMenuKeyboard(ctx.binding, ctx.miniAppUrl) }
    );
    return true;
  }

  const key = rawText.trim().split(/\s+/)[0]?.toLowerCase().split('@')[0] ?? '';
  const { actor, selfTelegramId, selfPhoneId } = resolveAdminActor(ctx);

  // ── Hub /admin & menu:admin ────────────────────────────────────────────────
  if (key === '/admin' || key === '!admin' || key === 'admin' || key === 'menu:admin') {
    await ctx.transport.sendText(
      ctx.envelope.rawFrom,
      [
        '⚙️ *Panel Kontrol Admin Bot*',
        `Admin: *${ctx.binding.operatorName}*`,
        '',
        'Kelola ringkasan operasional, kesehatan koneksi, persetujuan operator baru, izin modul, dan log audit langsung dari sini:'
      ].join('\n'),
      { buttons: buildAdminMenuKeyboard(ctx.miniAppUrl) }
    );
    return true;
  }

  // ── admin:summary ──────────────────────────────────────────────────────────
  if (key === 'admin:summary') {
    if (!ctx.apiClient.adminGetSummary) {
      await ctx.transport.sendText(
        ctx.envelope.rawFrom,
        '❌ Endpoint ringkasan admin belum tersedia.',
        { buttons: buildAdminMenuKeyboard(ctx.miniAppUrl) }
      );
      return true;
    }

    const [sumRes, opnRes, wplRes] = await Promise.allSettled([
      ctx.apiClient.adminGetSummary(actor),
      ctx.binding.allowOpname ? ctx.apiClient.callOpname<OpnameListData>('list', {}) : Promise.resolve(null),
      ctx.binding.allowWpl
        ? ctx.apiClient.callWpl<WplWorkItem[]>('jobs.list', { onlyOpen: true })
        : Promise.resolve(null)
    ]);

    if (sumRes.status !== 'fulfilled' || !sumRes.value.ok || !sumRes.value.data) {
      const msg =
        sumRes.status === 'fulfilled'
          ? sumRes.value.error?.message ?? 'Error API.'
          : String(sumRes.reason);
      await ctx.transport.sendText(
        ctx.envelope.rawFrom,
        `❌ Gagal mengambil ringkasan admin: ${msg}`,
        { buttons: buildAdminSectionNavKeyboard('admin:summary') }
      );
      return true;
    }

    const s = sumRes.value.data;
    const opnList =
      opnRes.status === 'fulfilled' && opnRes.value && opnRes.value.ok ? opnRes.value.data : null;
    const wplJobs =
      wplRes.status === 'fulfilled' && wplRes.value && wplRes.value.ok ? wplRes.value.data : null;

    const lines = [
      '📊 *Ringkasan Eksekutif Warehouse*',
      '',
      '*Operasional Gudang & Proyek:*'
    ];
    if (opnList) {
      const lowCount = opnList.items.filter(
        (i) => i.status.toLowerCase() === 'low' || i.status.toLowerCase() === 'empty' || i.qty <= 5
      ).length;
      const badCount = opnList.items.filter((i) => i.status.toLowerCase() === 'bad').length;
      lines.push(`• Material Opname: *${opnList.total}* item (📉 Menipis: *${lowCount}*, ⚠️ Rusak: *${badCount}*)`);
    } else {
      lines.push(`• GAS Opname: ${s.opnameHealthy ? '✅ Terhubung' : '❌ Gangguan'}`);
    }

    if (wplJobs) {
      lines.push(`• Pekerjaan WPL Terbuka (Open): *${wplJobs.length}* WI`);
    } else {
      lines.push(`• GAS WPL: ${s.wplHealthy ? '✅ Terhubung' : '❌ Gangguan'}`);
    }

    lines.push(
      '',
      '*Operator & Antrean:*',
      `• Telegram: *${s.counts.activeTelegramBindings}/${s.counts.telegramBindings}* aktif · Pending: *${s.counts.pendingTelegram}*`,
      `• WhatsApp: *${s.counts.activePhoneBindings}/${s.counts.phoneBindings}* aktif · LID Pending: *${s.counts.pendingLids}*`,
      '',
      '*Layanan:*',
      `• SQLite: ${s.sqliteOk ? '✅ OK' : '❌ Error'} · WAHA: *${s.waha.status}* · Telegram: ${s.telegram.enabled ? (s.telegram.ok ? '✅ Aktif' : '⚠️ Gangguan') : 'Nonaktif'}`
    );

    await ctx.transport.sendText(ctx.envelope.rawFrom, lines.join('\n'), {
      buttons: buildAdminSectionNavKeyboard('admin:summary')
    });
    return true;
  }

  // ── admin:health ───────────────────────────────────────────────────────────
  if (key === 'admin:health') {
    if (!ctx.apiClient.adminGetSummary) {
      await ctx.transport.sendText(
        ctx.envelope.rawFrom,
        '❌ Endpoint health admin belum tersedia.',
        { buttons: buildAdminMenuKeyboard(ctx.miniAppUrl) }
      );
      return true;
    }

    const res = await ctx.apiClient.adminGetSummary(actor);
    if (!res.ok || !res.data) {
      await ctx.transport.sendText(
        ctx.envelope.rawFrom,
        `❌ Gagal memeriksa health sistem: ${res.error?.message ?? 'Error API.'}`,
        { buttons: buildAdminSectionNavKeyboard('admin:health') }
      );
      return true;
    }

    const s = res.data;
    const tgSource = s.telegram.source === 'admin_db' ? 'Admin Web (DB Terenkripsi)' : '.env';
    const tgBotTag = s.telegram.bot?.username ? `@${s.telegram.bot.username}` : '-';
    const lines = [
      '🩺 *Health Check & Status Channel Bot*',
      '',
      `• SQLite DB : ${s.sqliteOk ? '✅ OK' : '❌ Error'}`,
      `• GAS Opname: ${s.opnameHealthy ? '✅ Terhubung' : '❌ Gangguan'}`,
      `• GAS WPL   : ${s.wplHealthy ? '✅ Terhubung' : '❌ Gangguan'}`,
      `• WhatsApp  : ${s.waEnabled ? `${s.waha.ok ? '✅' : '⚠️'} ${s.waha.status}` : '⏸️ Dinonaktifkan'}`,
      `• Telegram  : ${s.telegram.enabled ? (s.telegram.ok ? `✅ Aktif (${s.telegram.mode})` : '⚠️ Gangguan') : '⏸️ Dinonaktifkan'}`,
      `  ↳ Bot: ${tgBotTag} · Sumber: ${tgSource}`,
      `  ↳ Token: ${s.telegram.maskedToken ?? 'belum disetel'} · Grup: ${s.telegram.allowGroups ? 'Diizinkan' : 'Private'}`,
      '',
      '_Token Telegram & pengaturan lanjutan dapat diubah langsung di web `/admin` tanpa restart._'
    ];

    await ctx.transport.sendText(ctx.envelope.rawFrom, lines.join('\n'), {
      buttons: buildAdminSectionNavKeyboard('admin:health')
    });
    return true;
  }

  // ── admin:pending ──────────────────────────────────────────────────────────
  if (key === 'admin:pending') {
    await renderPendingList(ctx, actor);
    return true;
  }

  // ── adm:apr:<tgId>:<role> ──────────────────────────────────────────────────
  if (key.startsWith('adm:apr:')) {
    const parts = rawText.trim().split(':');
    const tgId = parts[2]?.trim() ?? '';
    const roleRaw = parts[3]?.trim().toLowerCase() ?? 'teknisi';
    const validRole = (APP_ROLES as readonly string[]).includes(roleRaw)
      ? (roleRaw as AppRole)
      : 'teknisi';

    if (!ctx.apiClient.adminApprovePendingTelegram || !tgId) {
      await ctx.transport.sendText(
        ctx.envelope.rawFrom,
        '❌ Data persetujuan Telegram tidak valid.',
        { buttons: buildAdminMenuKeyboard(ctx.miniAppUrl) }
      );
      return true;
    }

    const defaults = roleDefaultsForApproval(validRole);
    const res = await ctx.apiClient.adminApprovePendingTelegram(actor, tgId, {
      role: validRole,
      allowOpname: defaults.allowOpname,
      allowWpl: defaults.allowWpl
    });
    if (!res.ok || !res.data) {
      await renderPendingList(
        ctx,
        actor,
        `❌ Gagal menyetujui \`${tgId}\`: ${res.error?.message ?? 'Error API.'}`
      );
      return true;
    }

    await renderPendingList(
      ctx,
      actor,
      `✅ Disetujui: *${res.data.operatorName}* (\`${tgId}\`) sebagai *${res.data.role}*.`
    );
    return true;
  }

  // ── adm:dis:<tgId> ─────────────────────────────────────────────────────────
  if (key.startsWith('adm:dis:')) {
    const tgId = rawText.trim().split(':')[2]?.trim() ?? '';
    if (!ctx.apiClient.adminDismissPendingTelegram || !tgId) {
      await ctx.transport.sendText(ctx.envelope.rawFrom, '❌ ID Telegram tidak valid.', {
        buttons: buildAdminMenuKeyboard(ctx.miniAppUrl)
      });
      return true;
    }

    const res = await ctx.apiClient.adminDismissPendingTelegram(actor, tgId);
    if (!res.ok) {
      await renderPendingList(
        ctx,
        actor,
        `❌ Gagal menghapus pending \`${tgId}\`: ${res.error?.message ?? 'Error API.'}`
      );
      return true;
    }

    await renderPendingList(ctx, actor, `🗑️ Permintaan Telegram \`${tgId}\` ditolak & dihapus.`);
    return true;
  }

  // ── admin:tg_users ─────────────────────────────────────────────────────────
  if (key === 'admin:tg_users') {
    await renderTelegramUsersList(ctx, actor);
    return true;
  }

  // ── adm:tg_role:<tgId>:<role> ──────────────────────────────────────────────
  if (key.startsWith('adm:tg_role:')) {
    const parts = rawText.trim().split(':');
    const tgId = parts[2]?.trim() ?? '';
    const roleRaw = parts[3]?.trim().toLowerCase() ?? '';
    if (
      !ctx.apiClient.adminUpdateTelegramBinding ||
      !tgId ||
      !(APP_ROLES as readonly string[]).includes(roleRaw)
    ) {
      await ctx.transport.sendText(ctx.envelope.rawFrom, '❌ Parameter role Telegram tidak valid.', {
        buttons: buildAdminMenuKeyboard(ctx.miniAppUrl)
      });
      return true;
    }

    const res = await ctx.apiClient.adminUpdateTelegramBinding(actor, tgId, {
      role: roleRaw as AppRole
    });
    if (!res.ok || !res.data) {
      await renderTelegramUsersList(
        ctx,
        actor,
        `❌ Gagal mengubah role: ${res.error?.message ?? 'Error API.'}`
      );
      return true;
    }

    await ctx.transport.sendText(
      ctx.envelope.rawFrom,
      renderTelegramUserDetailText(res.data, `✅ Role diperbarui menjadi *${res.data.role}*.`),
      { buttons: buildAdminTelegramUserDetailKeyboard(res.data, selfTelegramId) }
    );
    return true;
  }

  // ── adm:tg_tog / adm:tg_opn / adm:tg_wpl / adm:tg:<tgId> ───────────────────
  if (
    key.startsWith('adm:tg_tog:') ||
    key.startsWith('adm:tg_opn:') ||
    key.startsWith('adm:tg_wpl:') ||
    key.startsWith('adm:tg:')
  ) {
    const parts = rawText.trim().split(':');
    const actionKind = parts[1] ?? '';
    const tgId = parts[2]?.trim() ?? '';
    if (!ctx.apiClient.adminListTelegramBindings || !tgId) {
      await ctx.transport.sendText(ctx.envelope.rawFrom, '❌ ID operator Telegram tidak valid.', {
        buttons: buildAdminMenuKeyboard(ctx.miniAppUrl)
      });
      return true;
    }

    const listRes = await ctx.apiClient.adminListTelegramBindings(actor);
    if (!listRes.ok || !listRes.data) {
      await ctx.transport.sendText(
        ctx.envelope.rawFrom,
        `❌ Gagal memuat data operator: ${listRes.error?.message ?? 'Error API.'}`,
        { buttons: buildAdminMenuKeyboard(ctx.miniAppUrl) }
      );
      return true;
    }

    const existing = listRes.data.find((b) => b.telegramUserId === tgId);
    if (!existing) {
      await renderTelegramUsersList(ctx, actor, `❌ Operator Telegram \`${tgId}\` tidak ditemukan.`);
      return true;
    }

    if (actionKind === 'tg') {
      await ctx.transport.sendText(
        ctx.envelope.rawFrom,
        renderTelegramUserDetailText(existing),
        { buttons: buildAdminTelegramUserDetailKeyboard(existing, selfTelegramId) }
      );
      return true;
    }

    if (!ctx.apiClient.adminUpdateTelegramBinding) {
      await ctx.transport.sendText(ctx.envelope.rawFrom, '❌ Fitur update binding belum tersedia.', {
        buttons: buildAdminMenuKeyboard(ctx.miniAppUrl)
      });
      return true;
    }

    const patch =
      actionKind === 'tg_tog'
        ? { active: !existing.active }
        : actionKind === 'tg_opn'
          ? { allowOpname: !existing.allowOpname }
          : { allowWpl: !existing.allowWpl };

    const updRes = await ctx.apiClient.adminUpdateTelegramBinding(actor, tgId, patch);
    if (!updRes.ok || !updRes.data) {
      await ctx.transport.sendText(
        ctx.envelope.rawFrom,
        renderTelegramUserDetailText(
          existing,
          `❌ Gagal memperbarui: ${updRes.error?.message ?? 'Error API.'}`
        ),
        { buttons: buildAdminTelegramUserDetailKeyboard(existing, selfTelegramId) }
      );
      return true;
    }

    await ctx.transport.sendText(
      ctx.envelope.rawFrom,
      renderTelegramUserDetailText(updRes.data, '✅ Perubahan izin operator Telegram tersimpan.'),
      { buttons: buildAdminTelegramUserDetailKeyboard(updRes.data, selfTelegramId) }
    );
    return true;
  }

  // ── admin:wa_users & adm:wa_tog:<phone> ────────────────────────────────────
  if (key === 'admin:wa_users') {
    await renderPhoneUsersList(ctx, actor, selfPhoneId);
    return true;
  }

  if (key.startsWith('adm:wa_tog:')) {
    const phone = rawText.trim().split(':')[2]?.trim() ?? '';
    if (
      !ctx.apiClient.adminListPhoneBindings ||
      !ctx.apiClient.adminUpdatePhoneBinding ||
      !phone
    ) {
      await ctx.transport.sendText(
        ctx.envelope.rawFrom,
        '❌ Endpoint toggle operator WA belum tersedia.',
        { buttons: buildAdminMenuKeyboard(ctx.miniAppUrl) }
      );
      return true;
    }

    const listRes = await ctx.apiClient.adminListPhoneBindings(actor);
    if (!listRes.ok || !listRes.data) {
      await renderPhoneUsersList(
        ctx,
        actor,
        selfPhoneId,
        `❌ Gagal mengambil daftar WA: ${listRes.error?.message ?? 'Error API.'}`
      );
      return true;
    }

    const target = listRes.data.bindings.find((b) => b.phoneE164 === phone);
    if (!target) {
      await renderPhoneUsersList(
        ctx,
        actor,
        selfPhoneId,
        `❌ Operator WA \`${phone}\` tidak ditemukan.`
      );
      return true;
    }

    const updRes = await ctx.apiClient.adminUpdatePhoneBinding(actor, phone, {
      active: !target.active
    });
    if (!updRes.ok || !updRes.data) {
      await renderPhoneUsersList(
        ctx,
        actor,
        selfPhoneId,
        `❌ Gagal memperbarui \`${phone}\`: ${updRes.error?.message ?? 'Error API.'}`
      );
      return true;
    }

    await renderPhoneUsersList(
      ctx,
      actor,
      selfPhoneId,
      `✅ Status *${updRes.data.operatorName}* (${updRes.data.phoneE164}): ${updRes.data.active ? '🟢 Aktif' : '🔴 Nonaktif'}.`
    );
    return true;
  }

  // ── admin:audit ────────────────────────────────────────────────────────────
  if (key === 'admin:audit') {
    if (!ctx.apiClient.adminListAudit) {
      await ctx.transport.sendText(ctx.envelope.rawFrom, '❌ Endpoint audit log belum tersedia.', {
        buttons: buildAdminMenuKeyboard(ctx.miniAppUrl)
      });
      return true;
    }

    const res = await ctx.apiClient.adminListAudit(actor, 15);
    if (!res.ok || !res.data) {
      await ctx.transport.sendText(
        ctx.envelope.rawFrom,
        `❌ Gagal memuat audit log: ${res.error?.message ?? 'Error API.'}`,
        { buttons: buildAdminSectionNavKeyboard('admin:audit') }
      );
      return true;
    }

    const events = res.data.slice(0, 15);
    if (events.length === 0) {
      await ctx.transport.sendText(ctx.envelope.rawFrom, '📜 Belum ada catatan audit event.', {
        buttons: buildAdminSectionNavKeyboard('admin:audit')
      });
      return true;
    }

    const lines = [`📜 *15 Audit Log Terbaru*`, ''];
    events.forEach((ev, idx) => {
      const icon = ev.ok ? '✅' : '❌';
      const targetTxt = ev.target ? ` → ${ev.target}` : '';
      lines.push(
        `${idx + 1}. ${icon} [${ev.channel}] *${ev.actor}* · \`${ev.action}\`${targetTxt}`
      );
      lines.push(`   ${ev.createdAt}`);
    });

    await ctx.transport.sendText(ctx.envelope.rawFrom, lines.join('\n'), {
      buttons: buildAdminSectionNavKeyboard('admin:audit')
    });
    return true;
  }

  return false;
}
