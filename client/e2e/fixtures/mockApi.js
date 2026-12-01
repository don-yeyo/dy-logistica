const USERS = [
  {
    id: 1,
    email: 'gabrielt@donyeyo.com.ar',
    nombre: 'Gabriel T. (SysAdmin)',
    rol: 'sysadmin',
    organizacion_id: null,
    codigo_chofer: null,
    activo: 1
  },
  {
    id: 2,
    email: 'logistica@donyeyo.com.ar',
    nombre: 'Equipo Logística',
    rol: 'logistica',
    organizacion_id: null,
    codigo_chofer: null,
    activo: 1
  },
  {
    id: 3,
    email: 'chofer.perez@donyeyo.com.ar',
    nombre: 'Gustavo Gorrese',
    rol: 'chofer',
    organizacion_id: 406,
    codigo_chofer: '20225751294',
    activo: 1
  }
];

const HOJA_RUTA = {
  Transaccionid: 2140486,
  Hoja_de_ruta: '25952',
  Fecha: '2026-11-30',
  Viaje: 1,
  Chofer: 'Gustavo Gorrese',
  Transporte: 'Transporte Don Yeyo',
  Patente_camion: 'AE123BC',
  Patente_acoplado: 'AC456DE',
  EMail: 'chofer.perez@donyeyo.com.ar'
};

const LUGAR_CAPILLA = 'BULNES 1756 - Capilla del Monte (5016), Cordoba, Argentina';
const LUGAR_CLUCELLAS = 'AV SANTA FE 673 - Estacion Clucellas (2407), Santa Fe, Argentina';

export async function installMockApi(page, initialEmail = 'chofer.perez@donyeyo.com.ar') {
  let state = {
    entregas: [
      {
        Lugar_de_Entrega: LUGAR_CAPILLA,
        Transaccionid: 2140486,
        Productoid: 101,
        Producto: 'SALAME MILÁN X KG',
        Remitido: 10,
        Entregado: null,
        cantidad_lineas: 2
      },
      {
        Lugar_de_Entrega: LUGAR_CAPILLA,
        Transaccionid: 2140486,
        Productoid: 102,
        Producto: 'BONDIOLA FRESCA X KG',
        Remitido: 5,
        Entregado: null,
        cantidad_lineas: 1
      }
    ],
    devoluciones: [
      {
        Transaccionid: 2140486,
        id_etapa: '2140486-329',
        fecha: '2026-11-30',
        Lugar_de_Entrega: LUGAR_CAPILLA,
        id_cliente: 329,
        Cliente: 'BRANDING TEAM S.A.',
        id_remito_devoluciones: null,
        id_remito_devoluciones_item: null
      }
    ],
    cajones: [
      {
        Transaccionid: 2140486,
        Id_etapa: '2140486-329',
        Lugar_de_Entrega: LUGAR_CAPILLA,
        id_cliente: 329,
        Cliente: 'BRANDING TEAM S.A.',
        cajones_entregados: 4,
        cajones_devueltos: 2,
        diferencia: 2,
        pallets_entregados: 1,
        pallets_devueltos: 0,
        diferencia_pallets: 1,
        observaciones: ''
      }
    ],
    remitos: [
      {
        id: 8001,
        finne_transaccionID: 8001,
        finne_Fecha: '2026-11-30',
        finne_CodigoCliente: 329,
        finne_Cliente: 'BRANDING TEAM S.A.',
        finne_domicilio: LUGAR_CAPILLA,
        finne_Comprobante: 'R-0050-008001',
        nro_hoja_ruta: '25952',
        hoja_ruta_transaccion_id: 2140486,
        id_etapa: '2140486-329',
        ejemplar: 'ORIGINAL',
        ejemplares: [],
        ejemplares_registrados: 0,
        ejemplares_esperados: 2,
        pendiente_ejemplares: true,
        es_viaje_actual: true,
        estado_firma: 'PENDIENTE',
        tiene_firma_cliente: false,
        tiene_firma_intermediario: false
      },
      {
        id: 7900,
        finne_transaccionID: 7900,
        finne_Fecha: '2026-11-15',
        finne_CodigoCliente: 3358,
        finne_Cliente: 'CARLOS DE PUERTA S.R.L.',
        finne_domicilio: LUGAR_CAPILLA,
        finne_Comprobante: 'R-0050-007900',
        nro_hoja_ruta: '25810',
        hoja_ruta_transaccion_id: 2139000,
        id_etapa: '2139000-3358',
        ejemplar: 'TRIPLICADO',
        ejemplares: [
          {
            id: 1,
            ejemplar: 'TRIPLICADO',
            firmado_cliente: true,
            firmado_intermediario: false,
            no_firmado: false,
            observaciones: 'Recibido parcial',
            foto_url: '/uploads/prev.jpg',
            foto_sharepoint_url: 'https://donyeyosa416.sharepoint.com/:i:/r/sites/Administracin/Documentos%20compartidos/Logistica/prev.jpg',
            foto_nombre_archivo: 'prev.jpg',
            foto_preview_url: '/api/remitos/evidencias/1/foto?exp=9999999999&sig=mock',
            firma_url: '/uploads/prev_firma.png',
            firma_sharepoint_url: 'https://donyeyosa416.sharepoint.com/:i:/r/sites/Administracin/Documentos%20compartidos/Logistica/prev_firma.png',
            firma_nombre_archivo: 'prev_firma.png',
            firma_preview_url: '/api/remitos/evidencias/1/firma?exp=9999999999&sig=mock',
            tiene_firma_digital: true,
            firma_digital_base64: null,
            firma_receptor_dni: '30111222',
            firma_receptor_aclaracion: 'Carlos'
          }
        ],
        ejemplares_registrados: 1,
        ejemplares_esperados: 1,
        pendiente_ejemplares: false,
        ya_registrado: true,
        es_viaje_actual: false,
        estado_firma: 'FIRMADO_CLIENTE',
        tiene_firma_cliente: true,
        tiene_firma_intermediario: false,
        foto_url: '/uploads/prev.jpg',
        foto_sharepoint_url: 'https://donyeyosa416.sharepoint.com/:i:/r/sites/Administracin/Documentos%20compartidos/Logistica/prev.jpg',
        foto_nombre_archivo: 'prev.jpg',
        foto_preview_url: '/api/remitos/evidencias/1/foto?exp=9999999999&sig=mock',
        firma_url: '/uploads/prev_firma.png',
        firma_sharepoint_url: 'https://donyeyosa416.sharepoint.com/:i:/r/sites/Administracin/Documentos%20compartidos/Logistica/prev_firma.png',
        firma_nombre_archivo: 'prev_firma.png',
        firma_preview_url: '/api/remitos/evidencias/1/firma?exp=9999999999&sig=mock',
        tiene_firma_digital: true,
        firma_digital_base64: null,
        firma_receptor_dni: '30111222',
        firma_receptor_aclaracion: 'Carlos'
      }
    ],
    remitoOtroChofer: {
      id: 990001,
      finne_transaccionID: 990001,
      finne_Fecha: '2026-11-30',
      finne_CodigoCliente: 777,
      finne_Cliente: 'CLIENTE OTRO RECORRIDO S.A.',
      finne_domicilio: 'AV. SAN MARTIN 1200',
      finne_Comprobante: 'R-0099-000123',
      nro_hoja_ruta: '99999',
      hoja_ruta_transaccion_id: 9999999,
      id_etapa: '9999999-777',
      ejemplar: 'ORIGINAL',
      ejemplares: [],
      ejemplares_registrados: 0,
      ejemplares_esperados: 1,
      pendiente_ejemplares: true,
      ya_registrado: false,
      es_viaje_actual: false,
      estado_firma: 'PENDIENTE',
      tiene_firma_cliente: false,
      tiene_firma_intermediario: false
    },
    sugerencias: [],
    lastControlPayload: null,
    calls: { entregasPut: 0, devolucionesPost: 0, sugerenciasPost: 0, remitoControlPut: 0, uploadFotoPost: 0 }
  };

  await page.route('**/uploads/**', async (route) => {
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64'
    );
    await route.fulfill({ status: 200, contentType: 'image/png', body: png });
  });

  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const pathname = url.pathname;
    const method = req.method();
    const headerEmail = (req.headers()['x-user-email'] || initialEmail).toLowerCase();
    const activeUser = USERS.find((u) => u.email.toLowerCase() === headerEmail) || USERS[2];

    const json = (status, body) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify(body)
      });

    if (pathname === '/api/auth/me') {
      return json(200, {
        ok: true,
        user: activeUser,
        stats: { hojas_ruta_activas: ['25952'] }
      });
    }

    if (pathname === '/api/auth/users') {
      return json(200, { ok: true, users: USERS });
    }

    if (pathname === '/api/sugerencias' && method === 'POST') {
      const payload = req.postDataJSON();
      state.calls.sugerenciasPost += 1;
      const newId = state.sugerencias.length + 1;
      state.sugerencias.push({ id: newId, ...payload });
      return json(201, {
        ok: true,
        id: newId,
        estado_envio: 'ENVIADO',
        message: '¡Gracias! Tu sugerencia fue enviada correctamente.'
      });
    }

    if (pathname === '/api/hojas-ruta' && method === 'GET') {
      return json(200, {
        ok: true,
        fallback_sin_email: false,
        ventana_dias: { atras: 1, adelante: 1 },
        hojas_ruta: [HOJA_RUTA]
      });
    }

    if (pathname === '/api/hojas-ruta/2140486/lugares') {
      return json(200, {
        ok: true,
        hoja_ruta: HOJA_RUTA,
        lugares: [
          {
            lugar: LUGAR_CAPILLA,
            total_clientes: 2,
            clientes_preview: 'BRANDING TEAM S.A. · CARLOS DE PUERTA S.R.L.',
            total_remitos: 1,
            total_productos: 2,
            total_unidades: 15,
            productos_confirmados: state.entregas.filter((e) => e.Entregado !== null).length,
            confirmado: state.entregas.every((e) => e.Entregado !== null)
          },
          {
            lugar: LUGAR_CLUCELLAS,
            total_clientes: 1,
            clientes_preview: 'LEVRINO MARCIAL JESUS',
            total_remitos: 1,
            total_productos: 1,
            total_unidades: 4,
            productos_confirmados: 1,
            confirmado: true
          }
        ]
      });
    }

    if (pathname === '/api/hojas-ruta/2140486/entregas' && method === 'GET') {
      return json(200, {
        ok: true,
        hoja_ruta: HOJA_RUTA,
        lugar: LUGAR_CAPILLA,
        agrupado_por_producto: true,
        items: state.entregas
      });
    }

    if (pathname === '/api/hojas-ruta/2140486/entregas' && method === 'PUT') {
      const body = req.postDataJSON();
      state.calls.entregasPut += 1;
      for (const it of body.items || []) {
        const target = state.entregas.find((e) => e.Productoid === it.Productoid);
        if (target) target.Entregado = it.Entregado;
      }
      return json(200, {
        ok: true,
        lugar: body.lugar,
        agrupado_por_producto: true,
        items: state.entregas
      });
    }

    if (pathname === '/api/hojas-ruta/2140486/devoluciones' && method === 'GET') {
      return json(200, {
        ok: true,
        hoja_ruta: HOJA_RUTA,
        rows: state.devoluciones,
        catalogos: {
          productos: [
            { id_producto: 101, codigo: '101', nombre: 'SALAME MILÁN X KG', codigomtx: '7795293202158' },
            { id_producto: 102, codigo: '102', nombre: 'BONDIOLA FRESCA X KG', codigomtx: '7795293202999' }
          ],
          clientes: [
            { id_cliente: 329, codigo: '329', nombre: 'BRANDING TEAM S.A.', en_hoja_actual: true },
            { id_cliente: 531, codigo: '531', nombre: 'WAGGON S.R.L. (Habitual)', en_hoja_actual: false }
          ],
          motivos: [
            { id_motivo: 1, codigo: '1', descripcion: 'Mercadería Vencida' },
            { id_motivo: 2, codigo: '2', descripcion: 'Rotura de Envase' }
          ]
        }
      });
    }

    if (pathname === '/api/hojas-ruta/2140486/devoluciones' && method === 'POST') {
      const body = req.postDataJSON();
      state.calls.devolucionesPost += 1;
      return json(200, {
        ok: true,
        rows: state.devoluciones,
        resumen: { cabecerasCreadas: (body.clientes || []).length, itemsInsertados: 1, itemsActualizados: 0 },
        notificaciones_email: {
          habilitado: true,
          modo_prueba: true,
          enviados: 1,
          omitidos_sin_email: 0,
          errores: []
        }
      });
    }

    if (pathname === '/api/hojas-ruta/2140486/cajones' && method === 'GET') {
      return json(200, {
        ok: true,
        hoja_ruta: HOJA_RUTA,
        lugar: LUGAR_CAPILLA,
        items: state.cajones,
        clientes_catalogo: [
          { id_cliente: 329, codigo: '329', nombre: 'BRANDING TEAM S.A.', en_hoja_actual: true },
          { id_cliente: 531, codigo: '531', nombre: 'WAGGON S.R.L. (Habitual)', en_hoja_actual: false }
        ]
      });
    }

    if (pathname === '/api/hojas-ruta/2140486/cajones' && method === 'POST') {
      const body = req.postDataJSON();
      state.cajones = body.items || state.cajones;
      return json(200, { ok: true, items: state.cajones });
    }

    if (pathname === '/api/remitos/buscar' && method === 'GET') {
      const q = String(url.searchParams.get('q') || url.searchParams.get('transaccion_id') || url.searchParams.get('comprobante') || '').trim().toLowerCase();
      const all = [...state.remitos, state.remitoOtroChofer];
      const found = all.find(
        (r) => String(r.id) === q || String(r.finne_Comprobante || '').toLowerCase() === q
      );
      if (!found) {
        return json(404, { ok: false, error: 'No encontrado' });
      }
      return json(200, { ok: true, remito: found });
    }

    if (/^\/api\/remitos\/evidencias\/\d+\/(foto|firma)$/.test(pathname) && method === 'GET') {
      const pngBuffer = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
        'base64'
      );
      return route.fulfill({
        status: 200,
        contentType: 'image/png',
        body: pngBuffer
      });
    }

    if (pathname === '/api/remitos/upload-foto' && method === 'POST') {
      state.calls.uploadFotoPost += 1;
      const rawBody = req.postDataBuffer()?.toString('utf8') || '';
      const isFirma = rawBody.includes('name="tipo"') && rawBody.includes('firma');
      const fileName = isFirma ? 'FIRMA_CHOFER_mock.png' : 'mock.jpg';
      return json(200, {
        ok: true,
        foto: {
          tipo: isFirma ? 'firma' : 'foto',
          fileName,
          url: `/uploads/${fileName}`,
          sharepointUrl: `https://donyeyosa416.sharepoint.com/:i:/r/sites/Administracin/Documentos%20compartidos/Logistica/${fileName}`,
          effectiveUrl: `/uploads/${fileName}`,
          sharepointUploaded: true,
          sizeKb: 1
        }
      });
    }

    if (pathname === '/api/remitos/mis-remitos') {
      return json(200, {
        ok: true,
        total: state.remitos.length,
        lugar: LUGAR_CAPILLA,
        ejemplares_esperados_default: 1,
        hojas_ruta_disponibles: ['25952', '25810'],
        remitos: state.remitos
      });
    }

    if (pathname.startsWith('/api/remitos/') && pathname.endsWith('/control') && method === 'PUT') {
      state.calls.remitoControlPut += 1;
      const body = req.postDataJSON();
      state.lastControlPayload = body;
      const targetId = Number(pathname.split('/')[3]);
      const all = [...state.remitos, state.remitoOtroChofer];
      const target = all.find((r) => Number(r.id) === targetId);
      if (target) {
        target.estado_firma = body.estado_firma || target.estado_firma;
        target.tiene_firma_cliente = Boolean(body.firmado_cliente);
        target.tiene_firma_intermediario = Boolean(body.firmado_intermediario);
        target.ya_registrado = true;
        target.pendiente_ejemplares = false;
        if (Array.isArray(body.evidencias) && body.evidencias.length > 0) {
          target.evidencias = body.evidencias.map((ev, idx) => {
            const evId = ev.id || idx + 1;
            const hasFoto = Boolean(ev.foto_url || ev.foto_sharepoint_url || ev.foto_preview_base64);
            const hasFirma = Boolean(
              ev.firma_url || ev.firma_sharepoint_url || ev.firma_digital_base64 || ev.tiene_firma_digital
            );
            return {
              ...ev,
              id: evId,
              foto_preview_url: hasFoto ? `/api/remitos/evidencias/${evId}/foto?exp=9999999999&sig=mock` : null,
              firma_preview_url: hasFirma ? `/api/remitos/evidencias/${evId}/firma?exp=9999999999&sig=mock` : null,
              tiene_firma_digital: hasFirma
            };
          });
          target.evidencias_count = target.evidencias.length;
          target.foto_preview_url = target.evidencias[0]?.foto_preview_url || null;
          target.firma_preview_url = target.evidencias[0]?.firma_preview_url || null;
          target.tiene_firma_digital = Boolean(target.evidencias[0]?.tiene_firma_digital);
        }
        target.foto_url = body.foto_url || target.foto_url || '/uploads/mock.jpg';
        target.firma_digital_base64 = body.firma_digital_base64 || target.firma_digital_base64;
        target.firma_receptor_dni = body.firma_receptor_dni || target.firma_receptor_dni;
        target.firma_receptor_aclaracion = body.firma_receptor_aclaracion || target.firma_receptor_aclaracion;
      }
      return json(200, { ok: true, remito: { id: targetId, ...body } });
    }

    // Endpoints Gestor de Escritorio (/api/admin/*)
    if (pathname === '/api/admin/dashboard') {
      return json(200, {
        ok: true,
        kpis: {
          total_hojas_ruta_activas: 5,
          total_items: 24,
          items_confirmados: 18,
          items_con_diferencia: 2,
          total_unidades_remitidas: 120,
          total_unidades_entregadas: 116,
          total_devoluciones_cabeceras: 2,
          total_devoluciones_items: 3,
          total_unidades_devueltas: 4,
          cajones_entregados: 10,
          cajones_devueltos: 8,
          cajones_diferencia: 2,
          usuarios_por_rol: { sysadmin: 1, logistica: 1, chofer: 1 }
        },
        ultimas_hojas_ruta: [
          {
            ...HOJA_RUTA,
            total_paradas: 2,
            total_items: 10,
            items_confirmados: 8,
            items_con_diferencia: 1
          }
        ],
        ultimos_eventos_auditoria: [
          {
            id_auditoria: 901,
            tabla_nombre: 'APP_SUGERENCIAS',
            operacion: 'INSERT',
            registro_pk: '1',
            usuario_app: 'chofer.perez@donyeyo.com.ar',
            usuario_rol: 'chofer',
            fecha_hora: '2026-11-30 10:00:00'
          }
        ]
      });
    }

    if (pathname === '/api/admin/hojas-ruta') {
      return json(200, {
        ok: true,
        hojas_ruta: [{ ...HOJA_RUTA, total_paradas: 2, total_items: 10, items_confirmados: 8, items_con_diferencia: 1 }],
        pagination: { page: 1, page_size: 15, total: 1, total_pages: 1 }
      });
    }

    if (pathname === '/api/admin/devoluciones') {
      return json(200, {
        ok: true,
        devoluciones: [],
        faltantes: [],
        pagination: {
          devoluciones: { page: 1, page_size: 15, total: 0, total_pages: 1 },
          faltantes: { page: 1, page_size: 15, total: 0, total_pages: 1 }
        }
      });
    }

    if (pathname === '/api/admin/cajones') {
      return json(200, {
        ok: true,
        cajones: [],
        pagination: { page: 1, page_size: 15, total: 0, total_pages: 1 }
      });
    }

    if (pathname === '/api/admin/usuarios') {
      return json(200, {
        ok: true,
        usuarios: USERS,
        pagination: { page: 1, page_size: 15, total: USERS.length, total_pages: 1 }
      });
    }

    if (pathname === '/api/admin/organizaciones') {
      return json(200, {
        ok: true,
        organizaciones: [{ Organizacionid: 406, Codigo: '2022', Nombre: 'Gustavo Gorrese', EMail: 'chofer.perez@donyeyo.com.ar' }]
      });
    }

    if (pathname === '/api/admin/auditoria') {
      return json(200, {
        ok: true,
        auditoria: [
          {
            id_auditoria: 901,
            tabla_nombre: 'APP_SUGERENCIAS',
            operacion: 'INSERT',
            registro_pk: '1',
            usuario_app: 'chofer.perez@donyeyo.com.ar',
            usuario_rol: 'chofer',
            usuario_db: 'DBAdmin_Glog',
            fecha_hora: '2026-11-30 10:00:00'
          }
        ],
        pagination: { page: 1, page_size: 15, total: 1, total_pages: 1 }
      });
    }

    return json(404, { ok: false, error: `Mock API no manejado: ${method} ${pathname}` });
  });

  return {
    getState: () => state,
    LUGAR_CAPILLA,
    LUGAR_CLUCELLAS
  };
}
