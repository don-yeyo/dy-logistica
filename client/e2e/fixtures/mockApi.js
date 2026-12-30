const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

export const LUGAR_CAPILLA = 'CAPILLA 759 - La Rioja Capital';

export async function installMockApi(page, userEmail = 'chofer.perez@donyeyo.com.ar') {
  const isSysadmin = userEmail.includes('gabrielt');
  const state = {
    calls: {
      novedadesPost: 0,
      retornablesPost: 0,
      firmasPost: 0,
      firmasPatch: 0,
      firmasDelete: 0,
      cerrarPost: 0,
      motivosPut: 0,
      sugerenciasPost: 0
    },
    informesCerrados: {},
    novedades: [],
    retornables: [
      {
        Transaccionid: 2140486,
        Id_etapa: '2140486-1',
        Lugar_de_Entrega: LUGAR_CAPILLA,
        id_cliente: 50,
        Cliente: 'BRANDING TEAM S.A.',
        cajones_entregados: 0,
        cajones_devueltos: 0,
        diferencia_cajones: 0,
        pallets_entregados: 0,
        pallets_devueltos: 0,
        diferencia_pallets: 0
      }
    ],
    firmas: [],
    nextFirmaId: 1,
    motivos: [
      { codigo: 2, descripcion: 'FALTANTE DE ORIGEN', tipo_novedad: 'ENTREGA', tipo_novedad_erp: null, activo: 1 },
      { codigo: 4, descripcion: 'ROTO', tipo_novedad: 'ENTREGA o DEVOLUCION', tipo_novedad_erp: null, activo: 1 },
      { codigo: 11, descripcion: 'DEVOLUCIONES LIBRES', tipo_novedad: 'DEVOLUCION', tipo_novedad_erp: null, activo: 1 }
    ]
  };

  const hrRow = {
    Transaccionid: 2140486,
    Hoja_de_ruta: '25952',
    Fecha: '2026-12-22',
    Viaje: 'V-101',
    Chofer: 'Gustavo Gorrese',
    Transporte: 'Transporte Don Yeyo',
    Patente_camion: 'AF140TU',
    Patente_acoplado: 'AB545HC',
    EMail: userEmail,
    total_paradas: 1,
    total_novedades: 0,
    total_firmas: 0
  };

  const fulfillJson = (route, status, body) =>
    route.fulfill({
      status,
      contentType: 'application/json',
      body: JSON.stringify(body)
    });

  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const pathname = url.pathname;
    const method = req.method();

    if (pathname.endsWith('/auth/me')) {
      return fulfillJson(route, 200, {
        ok: true,
        user: {
          id: isSysadmin ? 1 : 10,
          email: userEmail,
          nombre: isSysadmin ? 'Gabriel Tonelli' : 'Gustavo Gorrese',
          rol: isSysadmin ? 'sysadmin' : 'chofer',
          organizacion_id: isSysadmin ? null : 406,
          activo: 1
        }
      });
    }

    if (pathname.endsWith('/auth/users')) {
      return fulfillJson(route, 200, { ok: true, users: [] });
    }

    if (pathname.endsWith('/hojas-ruta') && method === 'GET') {
      return fulfillJson(route, 200, { ok: true, hojas_ruta: [hrRow] });
    }

    if (pathname.includes('/hojas-ruta/') && pathname.endsWith('/lugares')) {
      return fulfillJson(route, 200, {
        ok: true,
        hoja_ruta: hrRow,
        lugares: [
          {
            lugar: LUGAR_CAPILLA,
            total_clientes: 1,
            clientes_preview: 'BRANDING TEAM S.A.',
            total_remitos: 2,
            total_novedades: state.novedades.length,
            total_retornables: 0,
            total_firmas: state.firmas.length
          }
        ]
      });
    }

    if (pathname.includes('/hojas-ruta/') && pathname.endsWith('/novedades')) {
      if (method === 'GET') {
        return fulfillJson(route, 200, {
          ok: true,
          hoja_ruta: hrRow,
          lugar: LUGAR_CAPILLA,
          etapas: [{ Id_etapa: '2140486-1', Lugar_de_Entrega: LUGAR_CAPILLA, Id_cliente: 50, Cliente: 'BRANDING TEAM S.A.' }],
          clientes_etapa: [{ Id_cliente: 50, Codigo_Cliente: 'C50', Cliente: 'BRANDING TEAM S.A.', Id_etapa: '2140486-1', Lugar_de_Entrega: LUGAR_CAPILLA, en_hoja_actual: true }],
          novedades: state.novedades,
          items_a_entregar: [
            { Operacionitemid_remito: 701, Id_etapa: '2140486-1', Lugar_de_Entrega: LUGAR_CAPILLA, Id_transaccion_remito: 500, Numeroremito: 'R-0050-008001', Id_cliente: 50, Productoid: 10, Producto: 'SALAME MILÁN X KG', Cantidad: 5 }
          ],
          catalogos: {
            productos: [{ id_producto: 10, codigo: 'P10', nombre: 'SALAME MILÁN X KG', codigomtx: '7795293202158' }],
            clientes: [
              { id_cliente: 50, codigo: 'C50', nombre: 'BRANDING TEAM S.A.' },
              { id_cliente: 99, codigo: 'C99', nombre: 'CLIENTE OTRO VIAJE SRL' }
            ],
            motivos: state.motivos
          }
        });
      }
      if (method === 'POST') {
        const body = req.postDataJSON() || {};
        state.calls.novedadesPost += 1;
        state.novedades = (body.novedades || []).map((n, i) => ({ ...n, NovedadId: i + 1 }));
        return fulfillJson(route, 200, { ok: true, novedades: state.novedades });
      }
    }

    if (pathname.includes('/hojas-ruta/') && pathname.endsWith('/productos-cliente')) {
      return fulfillJson(route, 200, {
        ok: true,
        source: 'finnegans',
        productos: [
          { id_producto: 10, codigo: 'P10', nombre: 'SALAME MILÁN X KG', codigomtx: '7795293202158' }
        ]
      });
    }

    if (pathname.includes('/hojas-ruta/') && pathname.endsWith('/estado-lugar')) {
      const hasFoto = state.firmas.some(
        (f) => Number(f.Id_transaccion_remito) === 500 || f.Nro_remito === 'R-0050-008001'
      );
      return fulfillJson(route, 200, {
        ok: true,
        hoja_ruta_cerrada: false,
        clientes: [
          {
            Id_cliente: 50,
            Cliente: 'BRANDING TEAM S.A.',
            estado: state.informesCerrados[50] ? 'CERRADO' : 'ABIERTO',
            total_novedades: state.novedades.length,
            has_retornables: state.calls.retornablesPost > 0,
            total_remitos: 1,
            total_firmas: state.firmas.length,
            remitos_sin_foto: hasFoto ? [] : [{ Id_transaccion_remito: 500, Numeroremito: 'R-0050-008001' }],
            sin_registros: state.novedades.length === 0 && state.calls.retornablesPost === 0 && state.firmas.length === 0
          }
        ],
        remitos_sin_foto_mensajes: hasFoto ? [] : ['Falta fotografía de Remito R-0050-008001']
      });
    }

    if (pathname.includes('/hojas-ruta/') && pathname.endsWith('/cerrar-informe') && method === 'POST') {
      state.calls.cerrarPost += 1;
      state.informesCerrados[50] = true;
      return fulfillJson(route, 200, {
        ok: true,
        message: 'Informe cerrado y enviado correctamente.',
        es_correccion: false,
        email_result: { sent: true, simulatedTest: false }
      });
    }

    if (pathname.includes('/hojas-ruta/') && pathname.endsWith('/reabrir-cliente') && method === 'POST') {
      const body = req.postDataJSON() || {};
      delete state.informesCerrados[Number(body.id_cliente)];
      return fulfillJson(route, 200, { ok: true, message: 'Reabierto.' });
    }

    if (pathname.includes('/hojas-ruta/') && pathname.endsWith('/retornables')) {
      if (method === 'GET') {
        return fulfillJson(route, 200, {
          ok: true,
          hoja_ruta: hrRow,
          lugar: LUGAR_CAPILLA,
          informes_clientes: state.informesCerrados[50] ? [{ Id_cliente: 50, estado: 'CERRADO' }] : [],
          items: state.retornables
        });
      }
      if (method === 'POST') {
        const body = req.postDataJSON() || {};
        state.calls.retornablesPost += 1;
        state.retornables = (body.items || []).map((it) => ({
          ...it,
          diferencia_cajones: Number(it.cajones_devueltos) - Number(it.cajones_entregados),
          diferencia_pallets: Number(it.pallets_devueltos) - Number(it.pallets_entregados)
        }));
        return fulfillJson(route, 200, { ok: true, items: state.retornables });
      }
    }

    if (pathname.includes('/remitos/firmas-etapa/')) {
      return fulfillJson(route, 200, {
        ok: true,
        transaccion_id: 2140486,
        lugar: LUGAR_CAPILLA,
        estado_cierre: 'PENDIENTE',
        informes_clientes: state.informesCerrados[50] ? [{ Id_cliente: 50, estado: 'CERRADO' }] : [],
        etapas: [
          {
            Id_etapa: '2140486-1',
            Lugar_de_Entrega: LUGAR_CAPILLA,
            Id_cliente: 50,
            Cliente: 'BRANDING TEAM S.A.',
            remitos: [{ Id_transaccion_remito: 500, Numeroremito: 'R-0050-008001' }],
            firmas: state.firmas
          }
        ]
      });
    }

    if (pathname.endsWith('/remitos/upload-foto') && method === 'POST') {
      return fulfillJson(route, 200, {
        ok: true,
        foto: {
          tipo: 'foto',
          fileName: 'FOTO_CAM_CHOFER_mock.jpg',
          url: '/uploads/FOTO_CAM_CHOFER_mock.jpg',
          sharepointUrl: 'https://donyeyo.sharepoint.com/Logistica/FOTO_CAM_CHOFER_mock.jpg',
          effectiveUrl: 'https://donyeyo.sharepoint.com/Logistica/FOTO_CAM_CHOFER_mock.jpg',
          sharepointUploaded: true
        }
      });
    }

    if (pathname.match(/\/remitos\/firmas\/\d+\/imagen$/)) {
      return route.fulfill({ status: 200, contentType: 'image/png', body: PNG_1X1 });
    }

    if (pathname.endsWith('/remitos/firmas') && method === 'POST') {
      const body = req.postDataJSON() || {};
      state.calls.firmasPost += 1;
      const id = state.nextFirmaId++;
      const created = {
        ...body,
        Id_remito_firmado: id,
        Firmado_cliente: Boolean(body.Firmado_cliente),
        Firmado_distribuidor: Boolean(body.Firmado_distribuidor),
        imagen_preview_url: `/api/remitos/firmas/${id}/imagen?exp=9999999999&sig=mock`
      };
      state.firmas.push(created);
      return fulfillJson(route, 201, { ok: true, firma: created });
    }

    if (pathname.match(/\/remitos\/firmas\/\d+$/) && method === 'PATCH') {
      const id = Number(pathname.split('/').pop());
      const body = req.postDataJSON() || {};
      state.calls.firmasPatch += 1;
      state.firmas = state.firmas.map((f) =>
        f.Id_remito_firmado === id
          ? { ...f, Firmado_cliente: Boolean(body.Firmado_cliente), Firmado_distribuidor: Boolean(body.Firmado_distribuidor) }
          : f
      );
      return fulfillJson(route, 200, { ok: true, firma: state.firmas.find((f) => f.Id_remito_firmado === id) });
    }

    if (pathname.match(/\/remitos\/firmas\/\d+$/) && method === 'DELETE') {
      const id = Number(pathname.split('/').pop());
      state.calls.firmasDelete += 1;
      state.firmas = state.firmas.filter((f) => f.Id_remito_firmado !== id);
      return fulfillJson(route, 200, { ok: true, sharepoint_deleted: false });
    }

    if (pathname.endsWith('/remitos/buscar')) {
      return fulfillJson(route, 200, {
        ok: true,
        remito: { id: 500, finne_transaccionID: 500, finne_Comprobante: 'R-0050-008001' }
      });
    }

    if (pathname.endsWith('/admin/dashboard')) {
      return fulfillJson(route, 200, {
        ok: true,
        kpis: {
          total_hojas_ruta_activas: 3,
          total_novedades: state.novedades.length,
          novedades_entrega: 1,
          novedades_devolucion: 0,
          total_unidades_novedades: 2,
          cajones_entregados: 10,
          cajones_devueltos: 8,
          cajones_diferencia: 2,
          pallets_entregados: 4,
          pallets_devueltos: 2,
          pallets_diferencia: 2,
          total_firmas: state.firmas.length,
          usuarios_por_rol: { sysadmin: 1, logistica: 1, chofer: 3 }
        },
        ultimas_hojas_ruta: [hrRow],
        ultimos_eventos_auditoria: [{ id_auditoria: 1, tabla_nombre: 'v2_REMITOS_FIRMADOS', operacion: 'INSERT', registro_pk: '1', usuario_app: userEmail, usuario_rol: 'sysadmin', fecha_hora: '2026-12-22T15:00:00Z' }]
      });
    }

    if (pathname.endsWith('/admin/novedades')) {
      return fulfillJson(route, 200, {
        ok: true,
        novedades: [{ NovedadId: 1, Hoja_de_ruta: '25952', Cliente: 'BRANDING TEAM S.A.', Lugar_de_Entrega: LUGAR_CAPILLA, Producto: 'SALAME', Cantidad: 2, Motivo: 'ROTO', Tipo: 'DEVOLUCION_ANTERIOR', Numeroremito: null, usuario_email: 'chofer@donyeyo.com.ar' }],
        pagination: { page: 1, page_size: 15, total: 1, total_pages: 1 }
      });
    }

    if (pathname.endsWith('/admin/motivos-novedades') && method === 'GET') {
      return fulfillJson(route, 200, { ok: true, motivos: state.motivos });
    }

    if (pathname.includes('/admin/motivos-novedades/') && method === 'PUT') {
      const cod = Number(pathname.split('/').pop());
      const body = req.postDataJSON() || {};
      state.calls.motivosPut += 1;
      state.motivos = state.motivos.map((m) => (m.codigo === cod ? { ...m, tipo_novedad: body.tipo_novedad } : m));
      return fulfillJson(route, 200, { ok: true, motivo: state.motivos.find((m) => m.codigo === cod) });
    }

    if (pathname.endsWith('/admin/retornables')) {
      return fulfillJson(route, 200, {
        ok: true,
        retornables: [{ ...state.retornables[0], Hoja_de_ruta: '25952', Fecha: '2026-12-22', cajones_entregados: 6, cajones_devueltos: 4, diferencia_cajones: 2, pallets_entregados: 2, pallets_devueltos: 1, diferencia_pallets: 1 }],
        pagination: { page: 1, page_size: 15, total: 1, total_pages: 1 }
      });
    }

    if (pathname.endsWith('/admin/usuarios')) {
      return fulfillJson(route, 200, {
        ok: true,
        usuarios: [{ id: 10, nombre: 'Gustavo Gorrese', email: 'chofer.perez@donyeyo.com.ar', rol: 'chofer', activo: 1 }],
        pagination: { page: 1, page_size: 15, total: 1, total_pages: 1 }
      });
    }

    if (pathname.endsWith('/admin/auditoria')) {
      return fulfillJson(route, 200, {
        ok: true,
        auditoria: [{ id_auditoria: 1, tabla_nombre: 'v2_REMITOS_FIRMADOS', operacion: 'INSERT', registro_pk: '1', usuario_app: userEmail, usuario_rol: 'sysadmin', fecha_hora: '2026-12-22T15:00:00Z' }],
        pagination: { page: 1, page_size: 15, total: 1, total_pages: 1 }
      });
    }

    if (pathname.endsWith('/sugerencias') && method === 'POST') {
      state.calls.sugerenciasPost += 1;
      return fulfillJson(route, 200, { ok: true, message: 'Sugerencia enviada' });
    }

    return fulfillJson(route, 200, { ok: true });
  });

  return { LUGAR_CAPILLA, getState: () => state };
}
