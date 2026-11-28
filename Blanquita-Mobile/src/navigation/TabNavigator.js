import React from 'react';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useThemeColors } from '../context/ThemeContext';
import { useNetwork } from '../context/NetworkContext';
import { useNotificaciones } from '../context/NotificacionesContext';
import { HojaRutaScreen } from '../screens/Ruta/HojaRutaScreen';
import { MiInventarioScreen } from '../screens/Inventario/MiInventarioScreen';
import { CierreRutaScreen } from '../screens/Cierre/CierreRutaScreen';
import { SincronizacionScreen } from '../screens/Sync/SincronizacionScreen';
import { BandejaAvisosScreen } from '../screens/Avisos/BandejaAvisosScreen';
import { Truck, Boxes, DollarSign, Database, Bell } from 'lucide-react-native';

const Tab = createBottomTabNavigator();

export const TabNavigator = () => {
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const { pendientes } = useNetwork();
  const { conteoNoLeidas } = useNotificaciones();

  const bottomPad = Math.max(insets.bottom || 0, 8);
  const tabHeight = 56 + bottomPad;

  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarStyle: {
          backgroundColor: colors.tabBarBg,
          borderTopColor: colors.border,
          borderTopWidth: 1,
          height: tabHeight,
          paddingBottom: bottomPad,
          paddingTop: 8,
          elevation: 0,
        },
        tabBarActiveTintColor: colors.isDark ? colors.primaryText : colors.primaryDark,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '700',
        },
      }}
    >
      <Tab.Screen
        name="HojaRutaTab"
        component={HojaRutaScreen}
        options={{
          tabBarLabel: 'Ruta',
          tabBarIcon: ({ color, size }) => <Truck size={size} color={color} />,
        }}
      />
      <Tab.Screen
        name="AvisosTab"
        component={BandejaAvisosScreen}
        options={{
          tabBarLabel: 'Avisos',
          tabBarBadge: conteoNoLeidas > 0 ? conteoNoLeidas : undefined,
          tabBarBadgeStyle: {
            backgroundColor: colors.isDark ? '#B45309' : colors.accent,
            color: '#FFFFFF',
            fontSize: 10,
            fontWeight: '800',
          },
          tabBarIcon: ({ color, size }) => <Bell size={size} color={color} />,
        }}
      />
      <Tab.Screen
        name="MiInventarioTab"
        component={MiInventarioScreen}
        options={{
          tabBarLabel: 'Inventario',
          tabBarIcon: ({ color, size }) => <Boxes size={size} color={color} />,
        }}
      />
      <Tab.Screen
        name="CierreRutaTab"
        component={CierreRutaScreen}
        options={{
          tabBarLabel: 'Cierre',
          tabBarIcon: ({ color, size }) => <DollarSign size={size} color={color} />,
        }}
      />
      <Tab.Screen
        name="SincronizacionTab"
        component={SincronizacionScreen}
        options={{
          tabBarLabel: 'Conexión',
          tabBarBadge: pendientes > 0 ? pendientes : undefined,
          tabBarBadgeStyle: {
            backgroundColor: colors.isDark ? '#B45309' : colors.accent,
            color: '#FFFFFF',
            fontSize: 10,
            fontWeight: '800',
          },
          tabBarIcon: ({ color, size }) => <Database size={size} color={color} />,
        }}
      />
    </Tab.Navigator>
  );
};

export default TabNavigator;
