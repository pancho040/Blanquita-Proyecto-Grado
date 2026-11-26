import { describe, it, expect } from 'vitest';
import { resolverRutaAprobacionesContabilidad } from '@/utils/rutasAprobaciones';

describe('resolverRutaAprobacionesContabilidad', () => {
  it('resuelve /contabilidad/aprobaciones para Admin y Gerente', () => {
    expect(resolverRutaAprobacionesContabilidad({ esAdmin: true, tab: 'cobros_ruta', sucursal: 1 }))
      .toBe('/contabilidad/aprobaciones?sucursal=1&tab=cobros_ruta');
    expect(resolverRutaAprobacionesContabilidad({ idRol: 3, tab: 'entregas', sucursal: 2 }))
      .toBe('/contabilidad/aprobaciones?sucursal=2&tab=entregas');
  });

  it('resuelve /contabilidad/aprobaciones para Contador (Rol 4)', () => {
    expect(resolverRutaAprobacionesContabilidad({ idRol: 4, tab: 'cobros_ruta', sucursal: 1, foco: 799 }))
      .toBe('/contabilidad/aprobaciones?sucursal=1&tab=cobros_ruta&foco=799');
  });

  it('retorna null para Logística/Supervisor (Rol 5) o Chofer (Rol 6)', () => {
    expect(resolverRutaAprobacionesContabilidad({ idRol: 5 })).toBeNull();
    expect(resolverRutaAprobacionesContabilidad({ idRol: 6 })).toBeNull();
  });
});
