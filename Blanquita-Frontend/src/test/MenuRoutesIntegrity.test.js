import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  RutasAdmin,
  RutasContador,
  RutasSupervisor,
  RutasNavBar,
  RutasReportes,
} from '../constants/NavBarRoutes.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootPagesDir = path.resolve(__dirname, '../pages');

function getAllFiles(dirPath, arrayOfFiles = []) {
  const files = fs.readdirSync(dirPath);
  files.forEach((file) => {
    const fullPath = path.join(dirPath, file);
    if (fs.statSync(fullPath).isDirectory()) {
      getAllFiles(fullPath, arrayOfFiles);
    } else {
      arrayOfFiles.push(fullPath);
    }
  });
  return arrayOfFiles;
}

const pageFiles = getAllFiles(rootPagesDir);
const pagesSet = new Set();
pageFiles.forEach((f) => {
  if (!f.endsWith('.astro') && !f.endsWith('.js')) return;
  const rel = path.relative(rootPagesDir, f).split(path.sep).join('/');
  if (rel === 'index.astro') {
    pagesSet.add('/');
  } else if (rel.endsWith('/index.astro')) {
    const withoutIndex = '/' + rel.slice(0, -'/index.astro'.length);
    pagesSet.add(withoutIndex);
    pagesSet.add(withoutIndex + '/');
  } else {
    const route = '/' + rel.replace(/\.(astro|js)$/, '');
    pagesSet.add(route);
    pagesSet.add(route + '/');
  }
});

const prefijosConocidos = [
  'admin', 'administracion', 'supervisor', 'logistica', 'contador',
  'contabilidad', 'rrhh', 'encargado', 'operador', 'gerencia',
  'documentos', 'firma', 'seguridad',
];

function resolverRuta(basePath, prefijo, rutaItem, rutaSub = null) {
  if (rutaSub && rutaSub.startsWith('/')) {
    return rutaSub.replace(/\/+/g, '/').replace(/\/$/, '') || '/';
  }
  if (rutaItem && rutaItem.startsWith('/') && rutaSub === null) {
    return rutaItem.replace(/\/+/g, '/').replace(/\/$/, '') || '/';
  }

  const limpioItem = (rutaItem || '').replace(/^\/+/, '');
  const tienePrefijo = prefijosConocidos.some((p) => limpioItem.startsWith(p));
  let base = limpioItem;
  if (!tienePrefijo) {
    base = limpioItem === '' ? `${prefijo}/inicio` : `${basePath}/${limpioItem}`;
  }
  if (rutaSub !== null) {
    const limpioSub = (rutaSub || '').replace(/^\/+/, '');
    return `/${base}/${limpioSub}`.replace(/\/+/g, '/').replace(/\/$/, '');
  }
  return `/${base}`.replace(/\/+/g, '/').replace(/\/$/, '');
}

const menus = {
  administracion: { basePath: 'administracion', prefijo: 'administracion', items: RutasAdmin },
  contabilidad: { basePath: 'contabilidad', prefijo: 'contabilidad', items: RutasContador },
  logistica: { basePath: 'logistica', prefijo: 'logistica', items: RutasSupervisor },
  operador: { basePath: 'operador', prefijo: 'operador', items: RutasNavBar.filter((item) => !item.isLider) },
  encargado: { basePath: 'encargado', prefijo: 'encargado', items: RutasNavBar },
  reportes: { basePath: 'encargado/reportes', prefijo: 'encargado', items: RutasReportes },
};

describe('Integridad del Menú de Navegación y Páginas Astro', () => {
  for (const [rol, cfg] of Object.entries(menus)) {
    it(`Todas las rutas del menú para [${rol}] deben apuntar a páginas existentes`, () => {
      const broken = [];
      for (const item of cfg.items) {
        if (item.subrutas && Array.isArray(item.subrutas)) {
          for (const sub of item.subrutas) {
            const url = resolverRuta(cfg.basePath, cfg.prefijo, item.ruta, sub.ruta);
            if (!pagesSet.has(url)) {
              broken.push({ rol, tipo: 'subruta', item: item.titulo, sub: sub.titulo, url });
            }
          }
        } else {
          const url = resolverRuta(cfg.basePath, cfg.prefijo, item.ruta);
          if (!pagesSet.has(url)) {
            broken.push({ rol, tipo: 'item', item: item.titulo, url });
          }
        }
      }
      expect(broken).toEqual([]);
    });
  }
});
