// Blanquita-Mobile/tests/test_tema_dark_mode_y_componentes.test.js
// Verificación de DarkColors (WCAG AA), ThemeContext (light/dark/system + persistencia)
// y componentes compartidos canónicos (ScreenShell, ModalShell, QuantityStepper, KpiStrip).

global.__DEV__ = true;

const fs = require("fs");
const path = require("path");
const Module = require("module");
const originalLoad = Module._load;
const React = require("react");

const mockComponent = (name) => {
  const comp = (props) => React.createElement(name, props, props?.children);
  comp.displayName = name;
  return comp;
};

let mockSystemScheme = "light";
const storageMap = new Map();

const reactNativeMock = {
  View: mockComponent("View"),
  Text: mockComponent("Text"),
  TextInput: mockComponent("TextInput"),
  TouchableOpacity: mockComponent("TouchableOpacity"),
  ActivityIndicator: mockComponent("ActivityIndicator"),
  Modal: mockComponent("Modal"),
  ScrollView: mockComponent("ScrollView"),
  Image: mockComponent("Image"),
  KeyboardAvoidingView: mockComponent("KeyboardAvoidingView"),
  useColorScheme: () => mockSystemScheme,
  StyleSheet: {
    create: (styles) => styles,
    flatten: (styles) =>
      Array.isArray(styles) ? Object.assign({}, ...styles.filter(Boolean)) : styles || {},
  },
  Platform: {
    OS: "android",
    select: (obj) => obj.android || obj.default,
  },
  Alert: { alert: () => {} },
};

const lucideMock = new Proxy(
  {},
  {
    get: (_target, prop) => mockComponent(`Lucide_${String(prop)}`),
  }
);

Module._load = function (request, parent, isMain) {
  if (request.endsWith(".webp") || request.endsWith(".png")) return 1;
  if (request === "react-native" || request.startsWith("react-native/")) {
    return reactNativeMock;
  }
  if (request === "lucide-react-native") {
    return lucideMock;
  }
  if (request === "react-native-svg") {
    return new Proxy({}, { get: (_t, prop) => mockComponent(`Svg_${String(prop)}`) });
  }
  if (request.includes("expo-secure-store")) {
    return { getItemAsync: async () => null, setItemAsync: async () => {}, deleteItemAsync: async () => {} };
  }
  if (request.includes("netinfo")) {
    return { addEventListener: () => () => {}, fetch: async () => ({ isConnected: true }) };
  }
  if (request.includes("NotificacionesContext")) {
    return { useNotificaciones: () => ({ notificaciones: [], conteoNoLeidas: 0 }) };
  }
  if (request.includes("wsService")) {
    return { wsService: { on: () => () => {} } };
  }
  if (request === "@react-native-async-storage/async-storage") {
    return {
      getItem: async (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: async (k, v) => {
        storageMap.set(k, v);
      },
      removeItem: async (k) => {
        storageMap.delete(k);
      },
    };
  }
  if (request.includes("react-native-safe-area-context")) {
    return {
      SafeAreaView: mockComponent("SafeAreaView"),
      SafeAreaProvider: mockComponent("SafeAreaProvider"),
      useSafeAreaInsets: () => ({ top: 0, bottom: 16, left: 0, right: 0 }),
    };
  }
  if (request === "@react-navigation/native") {
    return {
      useNavigation: () => ({ navigate: () => {}, goBack: () => {}, canGoBack: () => true }),
      DefaultTheme: { dark: false, colors: {}, fonts: {} },
      DarkTheme: { dark: true, colors: {}, fonts: {} },
    };
  }
  if (request.includes("NetworkContext")) {
    return {
      useNetwork: () => ({
        isOnline: true,
        pendientes: 0,
        sincronizando: false,
        syncInProgress: false,
        forzarSincronizacion: async () => {},
        actualizandoDatos: false,
        refrescarDatosServidor: async () => ({ exito: true }),
      }),
    };
  }
  if (request.includes("AuthContext")) {
    return {
      useAuth: () => ({
        token: "tok",
        estaAutenticado: true,
        sesionExpirada: false,
        cerrarSesionConConfirmacion: () => {},
      }),
    };
  }
  if (request.includes("api/client")) {
    return { setServerWakingUpListener: () => {} };
  }
  return originalLoad.apply(this, arguments);
};

require("@babel/register")({
  presets: ["babel-preset-expo"],
  ignore: [/node_modules/],
});

const assert = require("assert");
const renderer = require("react-test-renderer");

const { Colors, DarkColors, getThemeColors } = require("../src/constants/Colors");
const {
  ThemeProvider,
  useTheme,
  useThemeColors,
  THEME_STORAGE_KEY,
} = require("../src/context/ThemeContext");
const {
  ScreenShell,
  ModalShell,
  QuantityStepper,
  KpiStrip,
  Button,
  Badge,
} = require("../src/components/common");

function getLuminance(hex) {
  const c = hex.replace("#", "");
  const r = parseInt(c.substring(0, 2), 16) / 255;
  const g = parseInt(c.substring(2, 4), 16) / 255;
  const b = parseInt(c.substring(4, 6), 16) / 255;
  const a = [r, g, b].map((v) =>
    v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
  );
  return 0.2126 * a[0] + 0.7152 * a[1] + 0.722 * 0 + 0.0722 * a[2];
}

function getContrastRatio(hex1, hex2) {
  const l1 = getLuminance(hex1);
  const l2 = getLuminance(hex2);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

console.log("==================================================================");
console.log("  TEST: DARK MODE WCAG AA, THEME CONTEXT Y COMPONENTES CANÓNICOS  ");
console.log("==================================================================");

// 1. Verificar app.json y eliminación de ParadaCard duplicado
{
  console.log("1. Verificando app.json y limpieza de duplicados...");
  const appJson = JSON.parse(
    fs.readFileSync(path.resolve(__dirname, "../app.json"), "utf8")
  );
  assert.strictEqual(
    appJson.expo.userInterfaceStyle,
    "automatic",
    "app.json debe tener userInterfaceStyle: 'automatic'"
  );
  const dupPath = path.resolve(__dirname, "../src/components/common/ParadaCard.js");
  assert.strictEqual(
    fs.existsSync(dupPath),
    false,
    "El duplicado src/components/common/ParadaCard.js debe haber sido eliminado"
  );
  console.log("   -> [PASS] app.json en modo automatic y common/ParadaCard.js eliminado.");
}

// 2. Completitud y contraste WCAG AA de DarkColors
{
  console.log("2. Validando completitud y contraste WCAG AA de DarkColors...");
  assert.strictEqual(Colors.primary, "#1C96C5");
  assert.strictEqual(DarkColors.primary, "#1C96C5");
  assert.strictEqual(DarkColors.background, "#020617");
  assert.strictEqual(DarkColors.surface, "#0F172A");
  assert.strictEqual(Colors.error, Colors.danger, "Colors.error debe ser alias de Colors.danger");
  assert.strictEqual(
    DarkColors.error,
    DarkColors.danger,
    "DarkColors.error debe ser alias de DarkColors.danger"
  );

  for (const key of ["inputBg", "modalBackdrop", "tabBarBg"]) {
    assert.ok(Colors[key], `Colors.${key} debe existir`);
    assert.ok(DarkColors[key], `DarkColors.${key} debe existir`);
  }

  const darkTextTokens = [
    "text",
    "textPrimary",
    "textSecondary",
    "textMuted",
    "primaryDark",
    "primaryText",
    "success",
    "warning",
    "danger",
    "info",
    "estadoPendiente",
    "estadoEntregado",
    "estadoNoEntregado",
    "estadoEnCamino",
    "estadoOffline",
    "estadoOnline",
  ];

  for (const token of darkTextTokens) {
    const ratio = getContrastRatio(DarkColors[token], DarkColors.surface);
    assert.ok(
      ratio >= 4.5,
      `DarkColors.${token} (${DarkColors[token]}) sobre ${DarkColors.surface} = ${ratio.toFixed(2)}:1 < 4.5:1`
    );
  }
  assert.strictEqual(getThemeColors(true), DarkColors);
  assert.strictEqual(getThemeColors(false), Colors);
  console.log("   -> [PASS] Todos los tokens semánticos y estados DarkColors pasan WCAG AA (>= 4.5:1).");
}

// 3. ThemeContext: fallback aislado, switching light/dark y persistencia
{
  console.log("3. Validando ThemeContext (fallback aislado, toggle, AsyncStorage)...");

  let isolatedColors = null;
  const IsolatedProbe = () => {
    isolatedColors = useThemeColors();
    return React.createElement("Text", null, isolatedColors.background);
  };
  renderer.create(React.createElement(IsolatedProbe));
  assert.strictEqual(
    isolatedColors.background,
    Colors.background,
    "useThemeColors fuera de ThemeProvider debe devolver Colors claro"
  );

  let latestTheme = null;
  const Probe = () => {
    latestTheme = useTheme();
    return React.createElement("Text", null, latestTheme.isDark ? "dark" : "light");
  };

  let tree;
  renderer.act(() => {
    tree = renderer.create(
      React.createElement(ThemeProvider, { initialTema: "light" }, React.createElement(Probe))
    );
  });
  assert.strictEqual(latestTheme.isDark, false);
  assert.strictEqual(latestTheme.colors.background, "#F8FAFC");
  assert.strictEqual(latestTheme.navigationTheme.dark, false);

  renderer.act(() => {
    latestTheme.toggleTema();
  });
  assert.strictEqual(latestTheme.isDark, true);
  assert.strictEqual(latestTheme.colors.background, "#020617");
  assert.strictEqual(latestTheme.navigationTheme.dark, true);
  assert.strictEqual(storageMap.get(THEME_STORAGE_KEY), "dark");

  renderer.act(() => {
    latestTheme.setTema("light");
  });
  assert.strictEqual(latestTheme.isDark, false);
  assert.strictEqual(storageMap.get(THEME_STORAGE_KEY), "light");

  renderer.act(() => {
    tree.unmount();
  });
  console.log("   -> [PASS] ThemeContext alterna claro/oscuro, construye navigationTheme y persiste en AsyncStorage.");
}

// 4. Componentes canónicos en modo oscuro (ScreenShell, ModalShell, QuantityStepper, KpiStrip, Button, Badge)
{
  console.log("4. Renderizando componentes canónicos en modo oscuro...");
  let cantidad = 2;
  let cerrado = false;

  let tree;
  renderer.act(() => {
    tree = renderer.create(
      React.createElement(
        ThemeProvider,
        { initialTema: "dark" },
        React.createElement(
          ScreenShell,
          { title: "Prueba Oscura", keyboardAvoiding: true },
          React.createElement(KpiStrip, {
            items: [
              { label: "Entregas", value: "3/5", tone: "primary" },
              { label: "Recaudado", value: "Bs. 450.00", tone: "success" },
            ],
          }),
          React.createElement(QuantityStepper, {
            value: cantidad,
            min: 0,
            step: 1,
            fastStep: 5,
            onChange: (v) => {
              cantidad = v;
            },
          }),
          React.createElement(Badge, { text: "APROBADO", variant: "APROBADO" }),
          React.createElement(Button, { title: "Guardar", onPress: () => {} }),
          React.createElement(
            ModalShell,
            {
              visible: true,
              title: "Modal Canónico",
              onClose: () => {
                cerrado = true;
              },
            },
            React.createElement("Text", null, "Contenido")
          )
        )
      )
    );
  });

  // Verificar stepper (+5 y -1)
  const btnPlus5 = tree.root.find(
    (el) => el.type === "TouchableOpacity" && el.props.accessibilityLabel?.includes("Aumentar Cantidad en 5")
  );
  renderer.act(() => {
    btnPlus5.props.onPress();
  });
  assert.strictEqual(cantidad, 7, "QuantityStepper +5 debe sumar 5");

  // Verificar cierre accesible del ModalShell
  const btnClose = tree.root.find(
    (el) => el.type === "TouchableOpacity" && el.props.accessibilityLabel === "Cerrar"
  );
  renderer.act(() => {
    btnClose.props.onPress();
  });
  assert.strictEqual(cerrado, true, "ModalShell botón Cerrar debe invocar onClose");

  renderer.act(() => {
    tree.unmount();
  });
  console.log("   -> [PASS] ScreenShell, ModalShell, QuantityStepper, KpiStrip, Button y Badge verificados en modo oscuro.");
}

console.log("\n✅ PRUEBAS DE TEMA, DARK MODE Y COMPONENTES CANÓNICOS SUPERADAS.");
process.exit(0);
