import { describe, it, expect } from 'vitest';
import { extraerMensajeError } from '../utils/validators';
import { interpretarErrorSucursal } from '../lib/branchApiHelper';

describe('Adaptación de detail cuando es un objeto estructurado (Web)', () => {
  it('extraerMensajeError maneja detail como string tradicional', () => {
    const data = { detail: 'Error simple en texto plano' };
    expect(extraerMensajeError(data)).toBe('Error simple en texto plano');
  });

  it('extraerMensajeError maneja detail como arreglo de Pydantic', () => {
    const data = {
      detail: [
        { loc: ['body', 'email'], msg: 'email inválido' },
        { loc: ['body', 'password'], msg: 'campo requerido' }
      ]
    };
    expect(extraerMensajeError(data)).toBe('email: email inválido | password: campo requerido');
  });

  it('extraerMensajeError desempaqueta detail cuando es objeto con { codigo, mensaje, detail }', () => {
    const data = {
      detail: {
        codigo: 'SUCURSAL_NO_PERMITIDA',
        mensaje: 'Acceso denegado: este registro pertenece a una sucursal fuera de su alcance.',
        detail: 'Detalle adicional'
      }
    };
    expect(extraerMensajeError(data)).toBe('Acceso denegado: este registro pertenece a una sucursal fuera de su alcance.');
  });

  it('extraerMensajeError desempaqueta detail cuando es objeto con { msg } o { message }', () => {
    const data1 = { detail: { msg: 'Mensaje desde msg' } };
    expect(extraerMensajeError(data1)).toBe('Mensaje desde msg');

    const data2 = { detail: { message: 'Mensaje desde message' } };
    expect(extraerMensajeError(data2)).toBe('Mensaje desde message');
  });

  it('extraerMensajeError soporta data.error (429 SlowAPI) y data.errores_campo', () => {
    expect(extraerMensajeError({ error: 'Límite de solicitudes excedido' })).toBe('Límite de solicitudes excedido');
    expect(
      extraerMensajeError({
        errores_campo: [
          { campo: 'monto', mensaje: 'debe ser mayor a 0' },
          { campo: 'fecha', mensaje: 'formato inválido' }
        ]
      })
    ).toBe('monto: debe ser mayor a 0 | fecha: formato inválido');
  });

  it('interpretarErrorSucursal no lanza TypeError con detail objeto y extrae mensaje de sucursal', () => {
    const error403 = {
      status: 403,
      response: {
        status: 403,
        data: {
          detail: {
            codigo: 'SUCURSAL_NO_PERMITIDA',
            mensaje: 'Acceso denegado: este pedido pertenece a una sucursal no permitida.',
            detail: 'Acceso denegado: este pedido pertenece a una sucursal no permitida.'
          }
        }
      }
    };
    const res = interpretarErrorSucursal(error403);
    expect(res).toContain('Acceso denegado: este pedido pertenece a una sucursal no permitida.');
  });
});
