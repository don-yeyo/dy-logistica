const nodemailer = require('nodemailer');
const { getTlsConfig } = require('@don-yeyo/security-kit');

const CATEGORIA_LABELS = {
  MEJORA: 'Mejora funcional',
  ERROR: 'Error / Problema',
  UX_UI: 'Diseño / Usabilidad',
  OTRO: 'Otra sugerencia'
};

function cleanEnv(val, fallback = '') {
  return String(val ?? fallback).replace(/^"+|"+$/g, '').trim();
}

function isDevMockAuthEnabled() {
  return cleanEnv(process.env.ALLOW_DEV_MOCK_AUTH).toLowerCase() === 'true';
}

function isEmailOnlyBccEnabled() {
  const raw = cleanEnv(process.env.EMAIL_ONLY_BCC).toLowerCase();
  return raw === 'true' || raw === '1' || isDevMockAuthEnabled();
}

function escapeHtml(value = '') {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function parseRecipientList(raw = '') {
  const seen = new Set();
  const list = [];
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  String(raw || '')
    .split(/[;,]/)
    .map((item) => cleanEnv(item).toLowerCase())
    .filter(Boolean)
    .forEach((email) => {
      if (emailRegex.test(email) && !seen.has(email)) {
        seen.add(email);
        list.push(email);
      }
    });

  return list;
}

class EmailService {
  constructor() {
    this.internalTransporter = null;
    this.fallbackTransporter = null;
    this.internalFrom = '';
    this.fallbackFrom = '';
    this.initTransporters();
  }

  initTransporters() {
    const alertaUser = cleanEnv(process.env.ALERTA_SMTP_USER);
    const alertaPass = cleanEnv(process.env.ALERTA_SMTP_PASSWORD);
    const alertaHost = cleanEnv(process.env.ALERTA_SMTP_HOST, 'smtp-mail.outlook.com');
    const alertaPort = parseInt(cleanEnv(process.env.ALERTA_SMTP_PORT, '587'), 10) || 587;
    const alertaEncrypt = cleanEnv(process.env.ALERTA_SMTP_ENCRYPT, 'tls').toLowerCase();
    const isAlertaSecure = alertaEncrypt === 'ssl' || alertaPort === 465;

    if (alertaHost && alertaUser && alertaPass) {
      this.internalTransporter = nodemailer.createTransport({
        host: alertaHost,
        port: alertaPort,
        secure: isAlertaSecure,
        auth: { user: alertaUser, pass: alertaPass },
        tls: getTlsConfig({ envVar: 'SMTP_TLS_REJECT_UNAUTHORIZED' }),
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000
      });
      const alertaName = cleanEnv(process.env.ALERTA_SMTP_NAME, 'Don Yeyo - Logística');
      this.internalFrom = `"${alertaName}" <${alertaUser}>`;
    }

    const smtpUser = cleanEnv(process.env.SMTP_USER);
    const smtpPass = cleanEnv(process.env.SMTP_PASS);
    const smtpHost = cleanEnv(process.env.SMTP_HOST);
    const smtpPort = parseInt(cleanEnv(process.env.SMTP_PORT, '465'), 10) || 465;
    const smtpSecure = cleanEnv(process.env.SMTP_SECURE) === 'true' || smtpPort === 465;

    if (smtpHost && smtpUser && smtpPass) {
      this.fallbackTransporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: smtpSecure,
        auth: { user: smtpUser, pass: smtpPass },
        tls: getTlsConfig({ envVar: 'SMTP_TLS_REJECT_UNAUTHORIZED' }),
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000
      });
      const fromName = cleanEnv(process.env.SMTP_FROM_NAME, 'Don Yeyo - Logística');
      const fromEmail = cleanEnv(process.env.SMTP_FROM_EMAIL, smtpUser);
      this.fallbackFrom = `"${fromName}" <${fromEmail}>`;
    }
  }

  getLogoHeaderHtml(titulo = '', subtitulo = '') {
    const logoUrl = cleanEnv(process.env.EMAIL_LOGO_URL);
    const logoRender = logoUrl
      ? `<img src="${escapeHtml(logoUrl)}" alt="Don Yeyo" style="max-height:46px; max-width:200px; object-fit:contain; margin-bottom:8px;" />`
      : `<h1 style="margin:0; font-size:1.5rem; letter-spacing:1px; font-weight:800; color:#ffffff;">DON YEYO</h1>`;

    return `
      <div style="background:#0d2c5c; color:#ffffff; padding:22px 20px; text-align:center; border-bottom:4px solid #e40521;">
        ${logoRender}
        ${titulo ? `<h2 style="margin:6px 0 0 0; font-size:1.2rem; font-weight:700; color:#ffffff;">${escapeHtml(titulo)}</h2>` : ''}
        ${subtitulo ? `<p style="margin:4px 0 0 0; opacity:0.88; font-size:0.84rem;">${escapeHtml(subtitulo)}</p>` : ''}
      </div>
    `;
  }

  async sendMail(mailOptions) {
    const primary = this.internalTransporter || this.fallbackTransporter;
    const primaryFrom = this.internalTransporter ? this.internalFrom : this.fallbackFrom;

    if (!primary) {
      throw new Error('El servidor de correo SMTP no está configurado en las variables de entorno.');
    }

    const { _bypassTestModeRedirect = false, ...cleanMailOptions } = mailOptions || {};

    const testMode =
      !_bypassTestModeRedirect &&
      (cleanEnv(process.env.EMAIL_TEST_MODE).toLowerCase() === 'true' ||
        cleanEnv(process.env.EMAIL_TEST_MODE) === '1');
    const testRecipient = cleanEnv(
      process.env.EMAIL_TEST_RECIPIENT,
      cleanEnv(process.env.ALERTA_SMTP_USER) || cleanEnv(process.env.SMTP_USER)
    );

    if (testMode && !testRecipient) {
      throw new Error('EMAIL_TEST_MODE está activo pero falta configurar EMAIL_TEST_RECIPIENT.');
    }

    const finalOptions = {
      from: primaryFrom,
      ...cleanMailOptions
    };

    if (testMode && testRecipient) {
      const originalTo = Array.isArray(cleanMailOptions.to)
        ? cleanMailOptions.to.join(', ')
        : String(cleanMailOptions.to || '');
      const originalCc = Array.isArray(cleanMailOptions.cc)
        ? cleanMailOptions.cc.join(', ')
        : String(cleanMailOptions.cc || '');
      const originalBcc = Array.isArray(cleanMailOptions.bcc)
        ? cleanMailOptions.bcc.join(', ')
        : String(cleanMailOptions.bcc || '');

      const origLines = [`Destinatarios originales: ${escapeHtml(originalTo)}`];
      if (originalCc) origLines.push(`CC original: ${escapeHtml(originalCc)}`);
      if (originalBcc) origLines.push(`BCC original: ${escapeHtml(originalBcc)}`);

      const bannerHtml = `
        <div style="background:#fef3c7; border:2px dashed #f59e0b; color:#92400e; padding:12px 14px; margin-bottom:16px; border-radius:8px; font-family:'Segoe UI', Tahoma, sans-serif; font-size:0.86rem; line-height:1.45;">
          <strong>MODO PRUEBAS (EMAIL_TEST_MODE)</strong><br/>
          ${origLines.join('<br/>')}
        </div>
      `;

      delete finalOptions.cc;
      delete finalOptions.bcc;
      finalOptions.to = testRecipient;
      finalOptions.subject = `[TESTING - Para: ${originalTo}] ${cleanMailOptions.subject}`;
      if (finalOptions.html) {
        finalOptions.html = `${bannerHtml}${finalOptions.html}`;
      }
    }

    try {
      const info = await primary.sendMail(finalOptions);
      return { info, simulatedTest: testMode && Boolean(testRecipient) };
    } catch (primaryErr) {
      if (this.fallbackTransporter && primary !== this.fallbackTransporter) {
        console.warn(`[EmailService] Falló SMTP primario (${primaryErr.message}). Reintentando con SMTP de respaldo...`);
        const info = await this.fallbackTransporter.sendMail({
          ...finalOptions,
          from: this.fallbackFrom
        });
        return { info, simulatedTest: testMode && Boolean(testRecipient) };
      }
      throw primaryErr;
    }
  }

  async sendSugerenciaEmail({ sugerenciaId, usuario, categoria, modulo, asunto, mensaje, recipients }) {
    const destList = Array.isArray(recipients) && recipients.length > 0
      ? recipients
      : parseRecipientList(process.env.SUGERENCIAS_EMAILS_DESTINO);

    if (destList.length === 0) {
      throw new Error('No hay destinatarios configurados en SUGERENCIAS_EMAILS_DESTINO.');
    }

    const catLabel = CATEGORIA_LABELS[categoria] || categoria || 'Mejora funcional';
    const userName = usuario?.nombre || 'Usuario';
    const userEmail = usuario?.email || 'No informado';
    const userRole = usuario?.rol || 'chofer';
    const moduloText = modulo || 'General';
    const fechaText = new Date().toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' });

    const headerHtml = this.getLogoHeaderHtml(
      `Nueva Sugerencia de Mejora #${sugerenciaId || ''}`,
      'Portal Logístico y App Móvil para Choferes'
    );

    const safeMensaje = escapeHtml(mensaje).replace(/\r?\n/g, '<br/>');

    const html = `
      <div style="font-family:'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width:620px; margin:auto; background:#ffffff; border:1px solid #e2e8f0; border-radius:12px; overflow:hidden;">
        ${headerHtml}
        <div style="padding:22px 24px; color:#1e293b; line-height:1.55;">
          <p style="margin-top:0;">Un usuario del sistema envió una nueva sugerencia o reporte de mejora:</p>

          <div style="background:#f1f5f9; padding:14px 16px; border-radius:8px; margin:14px 0; font-size:0.9rem;">
            <strong>Usuario:</strong> ${escapeHtml(userName)} (${escapeHtml(userEmail)})<br/>
            <strong>Rol:</strong> ${escapeHtml(userRole)}<br/>
            <strong>Categoría:</strong> ${escapeHtml(catLabel)}<br/>
            <strong>Módulo / Pantalla:</strong> ${escapeHtml(moduloText)}<br/>
            <strong>Fecha (AR):</strong> ${escapeHtml(fechaText)}
          </div>

          <h3 style="margin:18px 0 8px; color:#0d2c5c; font-size:1.05rem;">
            ${escapeHtml(asunto)}
          </h3>
          <div style="background:#f8fafc; border-left:4px solid #2563eb; padding:14px 16px; border-radius:6px; font-size:0.94rem; color:#0f172a;">
            ${safeMensaje}
          </div>
        </div>
        <div style="background:#f8fafc; padding:12px 16px; text-align:center; font-size:0.78rem; color:#64748b; border-top:1px solid #e2e8f0;">
          Don Yeyo S.A. · Portal Logístico DY-LOGISTICA-APP
        </div>
      </div>
    `;

    return this.sendMail({
      to: destList.join(', '),
      replyTo: userEmail && userEmail.includes('@') ? userEmail : undefined,
      subject: `[Sugerencia DY Logística #${sugerenciaId || '-'}] (${catLabel}) ${asunto}`,
      html
    });
  }

  async sendDevolucionComprobanteEmail({ hojaRuta, lugar, chofer, cliente, productos = [], fecha, bcc }) {
    const clientEmails = parseRecipientList(cliente?.email);
    const bccList = parseRecipientList(bcc ?? process.env.DEVOLUCIONES_EMAIL_BCC);
    const testMode =
      cleanEnv(process.env.EMAIL_TEST_MODE).toLowerCase() === 'true' ||
      cleanEnv(process.env.EMAIL_TEST_MODE) === '1';
    const devMockAuth = isDevMockAuthEnabled();
    const onlyBccMode = isEmailOnlyBccEnabled();

    if (onlyBccMode) {
      if (bccList.length === 0 && !testMode) {
        return {
          sent: false,
          skipped: true,
          reason: devMockAuth ? 'DEV_MOCK_SIN_BCC' : 'ONLY_BCC_SIN_DESTINATARIOS',
          suppressedClientEmails: true,
          to: [],
          bcc: []
        };
      }
    } else if (clientEmails.length === 0 && !testMode) {
      return {
        sent: false,
        skipped: true,
        reason: 'SIN_EMAIL',
        to: [],
        bcc: bccList
      };
    }

    const clienteNombre = cliente?.nombre || 'Cliente';
    const nroHr = hojaRuta?.Hoja_de_ruta || hojaRuta?.Numerocomprobante || hojaRuta?.Transaccionid || '-';
    const fechaText = fecha
      ? String(fecha).slice(0, 10)
      : new Date().toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' });
    const lugarText = lugar || 'Según hoja de ruta';
    const choferText = chofer?.nombre || chofer?.email || 'Chofer Don Yeyo';

    const rowsHtml = (productos || [])
      .map((p) => {
        const tipoText = p.Tipo === 'Virtual' ? 'Sin retorno' : 'Con retorno';
        const vencText = p.Vencimiento ? String(p.Vencimiento).slice(0, 10) : '-';
        const motivoText = p.Motivo || (p.codigo_motivo_dif ? `Cód. ${p.codigo_motivo_dif}` : '-');
        return `
          <tr>
            <td style="padding:8px 10px; border-bottom:1px solid #e2e8f0;">${escapeHtml(p.Producto || `Producto #${p.id_producto || ''}`)}</td>
            <td style="padding:8px 10px; border-bottom:1px solid #e2e8f0; text-align:center; font-weight:700;">${escapeHtml(String(p.Cantidad ?? 0))}</td>
            <td style="padding:8px 10px; border-bottom:1px solid #e2e8f0; text-align:center;">${escapeHtml(vencText)}</td>
            <td style="padding:8px 10px; border-bottom:1px solid #e2e8f0;">${escapeHtml(motivoText)}</td>
            <td style="padding:8px 10px; border-bottom:1px solid #e2e8f0; text-align:center;">${escapeHtml(tipoText)}</td>
          </tr>
        `;
      })
      .join('');

    const headerHtml = this.getLogoHeaderHtml(
      'Comprobante Digital de Devolución',
      `Hoja de Ruta #${nroHr}`
    );

    const onlyBccFlagLabel = devMockAuth ? 'ALLOW_DEV_MOCK_AUTH=true' : 'EMAIL_ONLY_BCC=true';
    const devMockBanner = onlyBccMode
      ? `
        <div style="background:#fef3c7; border:2px dashed #f59e0b; color:#92400e; padding:12px 14px; margin-bottom:16px; border-radius:8px; font-family:'Segoe UI', Tahoma, sans-serif; font-size:0.86rem; line-height:1.45;">
          <strong>MODO PRUEBAS (${onlyBccFlagLabel}):</strong> envío bloqueado a clientes externos (Destinatario original: ${escapeHtml(clientEmails.join(', ') || 'sin email')}). Remitido únicamente a copias ocultas (BCC).
        </div>
      `
      : '';

    const html = `
      <div style="font-family:'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width:660px; margin:auto; background:#ffffff; border:1px solid #e2e8f0; border-radius:12px; overflow:hidden;">
        ${headerHtml}
        <div style="padding:22px 24px; color:#1e293b; line-height:1.5;">
          ${devMockBanner}
          <p style="margin-top:0;">Estimado/a <strong>${escapeHtml(clienteNombre)}</strong>, le enviamos la constancia digital de la devolución registrada por nuestro transporte:</p>

          <div style="background:#f1f5f9; padding:14px 16px; border-radius:8px; margin:14px 0; font-size:0.9rem;">
            <strong>Cliente:</strong> ${escapeHtml(clienteNombre)}<br/>
            <strong>Hoja de Ruta:</strong> ${escapeHtml(String(nroHr))}<br/>
            <strong>Fecha:</strong> ${escapeHtml(fechaText)}<br/>
            <strong>Lugar de Entrega:</strong> ${escapeHtml(lugarText)}<br/>
            <strong>Chofer / Transporte:</strong> ${escapeHtml(choferText)}
          </div>

          <table style="width:100%; border-collapse:collapse; font-size:0.86rem; margin-top:12px;">
            <thead>
              <tr style="background:#0d2c5c; color:#ffffff; text-align:left;">
                <th style="padding:9px 10px;">Producto</th>
                <th style="padding:9px 10px; text-align:center;">Cant.</th>
                <th style="padding:9px 10px; text-align:center;">Venc.</th>
                <th style="padding:9px 10px;">Motivo</th>
                <th style="padding:9px 10px; text-align:center;">Modalidad</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml}
            </tbody>
          </table>
        </div>
        <div style="background:#f8fafc; padding:12px 16px; text-align:center; font-size:0.78rem; color:#64748b; border-top:1px solid #e2e8f0;">
          Don Yeyo S.A. · Comprobante automático generado por DY-LOGISTICA-APP
        </div>
      </div>
    `;

    const bypassRedirect = onlyBccMode && bccList.length > 0;
    const toHeader = onlyBccMode
      ? (bccList.length > 0 ? bccList.join(', ') : `sin-email@cliente.local (Cliente suprimido en modo prueba: ${clienteNombre})`)
      : (clientEmails.length > 0
        ? clientEmails.join(', ')
        : `sin-email@cliente.local (Cliente sin email en ERP: ${clienteNombre})`);
    const bccHeader = onlyBccMode
      ? undefined
      : (bccList.length > 0 ? bccList.join(', ') : undefined);
    const subjectPrefix = onlyBccMode && (bypassRedirect || !testMode) ? '[PRUEBA BCC] ' : '';

    const { info, simulatedTest } = await this.sendMail({
      to: toHeader,
      bcc: bccHeader,
      subject: `${subjectPrefix}Comprobante de Devolución - Don Yeyo (HR #${nroHr} · ${clienteNombre})`,
      html,
      _bypassTestModeRedirect: bypassRedirect
    });

    return {
      sent: true,
      skipped: false,
      simulatedTest,
      ...(onlyBccMode ? { suppressedClientEmails: true } : {}),
      messageId: info?.messageId || null,
      to: onlyBccMode ? [] : clientEmails,
      bcc: bccList
    };
  }

  async sendInformeCierreEmail({
    hojaRuta,
    lugar,
    chofer,
    destinatario,
    bcc,
    clientesInformes = [],
    esCorreccion = false,
    cambiosResumen = []
  }) {
    const destEmails = parseRecipientList(destinatario?.email);
    const bccList = parseRecipientList(bcc ?? process.env.INFORME_EMAIL_BCC ?? process.env.DEVOLUCIONES_EMAIL_BCC);
    const testMode =
      cleanEnv(process.env.EMAIL_TEST_MODE).toLowerCase() === 'true' ||
      cleanEnv(process.env.EMAIL_TEST_MODE) === '1';
    const devMockAuth = isDevMockAuthEnabled();
    const onlyBccMode = isEmailOnlyBccEnabled();

    if (onlyBccMode) {
      if (bccList.length === 0 && !testMode) {
        return {
          sent: false,
          skipped: true,
          reason: devMockAuth ? 'DEV_MOCK_SIN_BCC' : 'ONLY_BCC_SIN_DESTINATARIOS',
          suppressedClientEmails: true,
          to: [],
          bcc: []
        };
      }
    } else if (destEmails.length === 0 && bccList.length === 0 && !testMode) {
      return {
        sent: false,
        skipped: true,
        reason: 'SIN_DESTINATARIOS',
        to: [],
        bcc: []
      };
    }

    const nroHr = hojaRuta?.Hoja_de_ruta || hojaRuta?.Transaccionid || '-';
    const lugarText = lugar || 'Según hoja de ruta';
    const choferText = chofer?.nombre || chofer?.email || 'Chofer Don Yeyo';
    const fechaText = new Date().toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' });
    const destNombre = destinatario?.nombre || lugarText;

    const correctionBanner = esCorreccion
      ? `
        <div style="background:#fff7ed; border:2px solid #ea580c; color:#9a3412; padding:12px 14px; border-radius:8px; margin-bottom:16px; font-size:0.88rem;">
          <strong>⚠️ CORRECCIÓN DE INFORME REABIERTO</strong>
          ${cambiosResumen.length > 0
            ? `<ul style="margin:6px 0 0 18px; padding:0;">${cambiosResumen.map((c) => `<li>${escapeHtml(c)}</li>`).join('')}</ul>`
            : '<p style="margin:6px 0 0;">Este informe fue reabierto y vuelto a cerrar con modificaciones.</p>'}
        </div>
      `
      : '';

    const clientesHtml = (clientesInformes || [])
      .map((ci) => {
        const novRows = (ci.novedades || [])
          .map(
            (n) => `
              <tr>
                <td style="padding:6px 8px; border-bottom:1px solid #e2e8f0;">${escapeHtml(n.Tipo || '-')}</td>
                <td style="padding:6px 8px; border-bottom:1px solid #e2e8f0;">${escapeHtml(n.Motivo_diferencia || `Cód. ${n.codigo_motivo_dif}`)}</td>
                <td style="padding:6px 8px; border-bottom:1px solid #e2e8f0;">${escapeHtml(n.Producto || `#${n.Productoid}`)}</td>
                <td style="padding:6px 8px; border-bottom:1px solid #e2e8f0; text-align:center; font-weight:700;">${escapeHtml(String(n.Cantidad ?? 0))}</td>
                <td style="padding:6px 8px; border-bottom:1px solid #e2e8f0; text-align:center;">${escapeHtml(n.fecha_vencimiento ? String(n.fecha_vencimiento).slice(0, 10) : '-')}</td>
              </tr>`
          )
          .join('');

        const ret = ci.retornables || {};
        const firmas = ci.firmas || [];
        const firmasText = firmas.length > 0
          ? firmas.map((f) => {
              const s = f.Firmado_cliente && f.Firmado_distribuidor
                ? 'Cliente y Distrib./Op.'
                : f.Firmado_cliente
                  ? 'Cliente'
                  : f.Firmado_distribuidor
                    ? 'Distrib./Op.'
                    : 'Sin firma';
              return `${f.Nro_remito || 'Remito'} (${s})`;
            }).join(', ')
          : 'Sin remitos registrados';

        return `
          <div style="border:1px solid #cbd5e1; border-radius:10px; overflow:hidden; margin-bottom:14px;">
            <div style="background:#f1f5f9; padding:10px 14px; font-weight:700; color:#0d2c5c; font-size:0.95rem;">
              Cliente: ${escapeHtml(ci.Cliente || `ID ${ci.Id_cliente}`)}
            </div>
            <div style="padding:12px 14px; font-size:0.84rem; color:#1e293b;">
              <p style="margin:0 0 8px;">
                <strong>Retornables:</strong>
                Cajones Ent: ${escapeHtml(String(ret.cajones_entregados ?? 0))} / Dev: ${escapeHtml(String(ret.cajones_devueltos ?? 0))} (Dif: ${escapeHtml(String((ret.cajones_devueltos ?? 0) - (ret.cajones_entregados ?? 0)))})
                &nbsp;|&nbsp;
                Pallets Ent: ${escapeHtml(String(ret.pallets_entregados ?? 0))} / Dev: ${escapeHtml(String(ret.pallets_devueltos ?? 0))} (Dif: ${escapeHtml(String((ret.pallets_devueltos ?? 0) - (ret.pallets_entregados ?? 0)))})
              </p>
              <p style="margin:0 0 8px;"><strong>Remitos / Firmas:</strong> ${escapeHtml(firmasText)}</p>
              ${novRows
                ? `
                  <table style="width:100%; border-collapse:collapse; font-size:0.82rem; margin-top:6px;">
                    <thead>
                      <tr style="background:#0d2c5c; color:#ffffff; text-align:left;">
                        <th style="padding:6px 8px;">Tipo</th>
                        <th style="padding:6px 8px;">Motivo</th>
                        <th style="padding:6px 8px;">Producto</th>
                        <th style="padding:6px 8px; text-align:center;">Cant.</th>
                        <th style="padding:6px 8px; text-align:center;">Venc.</th>
                      </tr>
                    </thead>
                    <tbody>${novRows}</tbody>
                  </table>`
                : '<p style="margin:4px 0 0; color:#64748b;">Sin novedades registradas.</p>'}
            </div>
          </div>
        `;
      })
      .join('');

    const headerHtml = this.getLogoHeaderHtml(
      esCorreccion ? 'Informe de Entrega Corregido' : 'Informe de Entrega Cerrado',
      `Hoja de Ruta #${nroHr} · ${lugarText}`
    );

    const onlyBccFlagLabel = devMockAuth ? 'ALLOW_DEV_MOCK_AUTH=true' : 'EMAIL_ONLY_BCC=true';
    const devMockBanner = onlyBccMode
      ? `
        <div style="background:#fef3c7; border:2px dashed #f59e0b; color:#92400e; padding:12px 14px; margin-bottom:16px; border-radius:8px; font-family:'Segoe UI', Tahoma, sans-serif; font-size:0.86rem; line-height:1.45;">
          <strong>MODO PRUEBAS (${onlyBccFlagLabel}):</strong> envío bloqueado a clientes externos (Destinatario original: ${escapeHtml(destEmails.join(', ') || 'sin email')}). Remitido únicamente a copias ocultas (BCC).
        </div>
      `
      : '';

    const html = `
      <div style="font-family:'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width:680px; margin:auto; background:#ffffff; border:1px solid #e2e8f0; border-radius:12px; overflow:hidden;">
        ${headerHtml}
        <div style="padding:22px 24px; color:#1e293b; line-height:1.5;">
          ${devMockBanner}
          ${correctionBanner}
          <p style="margin-top:0;">Se confirma el cierre del informe de entrega para <strong>${escapeHtml(destNombre)}</strong>:</p>
          <div style="background:#f8fafc; padding:12px 14px; border-radius:8px; margin-bottom:14px; font-size:0.88rem; border:1px solid #e2e8f0;">
            <strong>Hoja de Ruta:</strong> ${escapeHtml(String(nroHr))}<br/>
            <strong>Lugar de Entrega:</strong> ${escapeHtml(lugarText)}<br/>
            <strong>Chofer / Transporte:</strong> ${escapeHtml(choferText)}<br/>
            <strong>Fecha / Hora (AR):</strong> ${escapeHtml(fechaText)}
            ${destEmails.length === 0 ? '<br/><span style="color:#b45309;"><strong>Aviso:</strong> El responsable del lugar no posee correo cargado; se remitió únicamente a copias internas (BCC).</span>' : ''}
          </div>
          ${clientesHtml}
        </div>
        <div style="background:#f8fafc; padding:12px 16px; text-align:center; font-size:0.78rem; color:#64748b; border-top:1px solid #e2e8f0;">
          Don Yeyo S.A. · Informe automático generado por DY-LOGISTICA-APP
        </div>
      </div>
    `;

    const bypassRedirect = onlyBccMode && bccList.length > 0;
    const subjectPrefix = `${onlyBccMode && (bypassRedirect || !testMode) ? '[PRUEBA BCC] ' : ''}${esCorreccion ? '[CORRECCIÓN] ' : ''}`;
    const toHeader = onlyBccMode
      ? (bccList.length > 0 ? bccList.join(', ') : `sin-email@cliente.local (Destinatario suprimido en modo prueba: ${destNombre})`)
      : (destEmails.length > 0 ? destEmails.join(', ') : bccList.join(', '));
    const bccHeader = onlyBccMode
      ? undefined
      : (destEmails.length > 0 && bccList.length > 0 ? bccList.join(', ') : undefined);

    const { info, simulatedTest } = await this.sendMail({
      to: toHeader,
      bcc: bccHeader,
      subject: `${subjectPrefix}Informe de Entrega - Don Yeyo (HR #${nroHr} · ${lugarText})`,
      html,
      _bypassTestModeRedirect: bypassRedirect
    });

    return {
      sent: true,
      skipped: false,
      simulatedTest,
      ...(onlyBccMode ? { suppressedClientEmails: true } : {}),
      sinEmailResponsable: destEmails.length === 0,
      messageId: info?.messageId || null,
      to: onlyBccMode ? [] : destEmails,
      bcc: bccList
    };
  }
}

module.exports = {
  emailService: new EmailService(),
  parseRecipientList,
  CATEGORIA_LABELS
};
