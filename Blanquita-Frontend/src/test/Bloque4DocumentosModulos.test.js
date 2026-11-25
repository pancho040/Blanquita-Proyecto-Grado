import { describe, it, expect } from 'vitest';
import {
  RutasAdmin,
  RutasContador,
  RutasSupervisor,
  RutasNavBar,
} from '@/constants/NavBarRoutes';
import { obtenerRutaVisorDocumento } from '@/lib/documentosRutas';

describe('Bloque 4: Eliminación módulo global Documentos y visor por módulo', () => {
  it('Ningún menú de rol incluye Firma y Documentos, Bandeja Documentos ni Documentos', () => {
    const todos = [...RutasAdmin, ...RutasContador, ...RutasSupervisor, ...RutasNavBar];
    for (const item of todos) {
      expect(item.titulo).not.toMatch(/Firma y Documentos|Bandeja Documentos|^Documentos$/i);
      if (Array.isArray(item.subrutas)) {
        for (const sub of item.subrutas) {
          expect(sub.titulo).not.toMatch(/Bandeja Documentos|^Documentos$/i);
        }
      }
    }
  });

  it('obtenerRutaVisorDocumento resuelve la ruta dentro del módulo y rol', () => {
    expect(obtenerRutaVisorDocumento({
      id: 'abc-1',
      tipoReporte: 'PLANILLA',
      usuario: { IdRol: 3, IsAdmin: true },
    })).toBe('/admin/rrhh/reportes/documentos/abc-1');

    expect(obtenerRutaVisorDocumento({
      id: 'abc-2',
      tipoReporte: 'FLUJO_CAJA',
      usuario: { IdRol: 4, IsAdmin: false },
    })).toBe('/contador/reportes/documentos/abc-2');

    expect(obtenerRutaVisorDocumento({
      id: 'abc-3',
      tipoReporte: 'CIERRE_RUTA',
      usuario: { IdRol: 5, IsAdmin: false },
    })).toBe('/supervisor/reportes/documentos/abc-3');
  });
});
