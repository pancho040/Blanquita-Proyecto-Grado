import React from 'react';
import { View, ActivityIndicator, StyleSheet } from 'react-native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useThemeColors } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { TabNavigator } from './TabNavigator';
import { LoginScreen } from '../screens/Auth/LoginScreen';
import { DetalleParadaScreen } from '../screens/Ruta/DetalleParadaScreen';
import { RegistrarEntregaScreen } from '../screens/Ruta/RegistrarEntregaScreen';
import { RegistrarCobroScreen } from '../screens/Ruta/RegistrarCobroScreen';
import { NuevoClienteScreen } from '../screens/Clientes/NuevoClienteScreen';
import { HistorialRutaScreen } from '../screens/Ruta/HistorialRutaScreen';

const Stack = createNativeStackNavigator();

// Configuración de Deep Links blanquita:// (Fase 1.1 - Punto C1)
export const linkingConfig = {
  prefixes: ['blanquita://', 'https://app.blanquita.com'],
  config: {
    screens: {
      Login: 'login',
      MainTabs: {
        screens: {
          HojaRutaTab: 'ruta',
          AvisosTab: 'avisos',
          MiInventarioTab: 'mi-inventario',
          CierreRutaTab: 'cierre',
          SincronizacionTab: 'sync',
        },
      },
      DetalleParada: 'parada/:id',
      RegistrarEntrega: 'entrega/:id',
      RegistrarCobro: 'cobro/:id',
      NuevoCliente: 'cliente/nuevo',
      HistorialRuta: 'historial',
    },
  },
};

export const AppNavigator = () => {
  const colors = useThemeColors();
  const { isAuthenticated, loading } = useAuth();

  if (loading) {
    return (
      <View style={[styles.loaderContainer, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <Stack.Navigator
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.background },
        animation: 'slide_from_right',
      }}
    >
      {!isAuthenticated ? (
        <Stack.Screen name="Login" component={LoginScreen} />
      ) : (
        <>
          <Stack.Screen name="MainTabs" component={TabNavigator} />
          <Stack.Screen name="DetalleParada" component={DetalleParadaScreen} />
          <Stack.Screen name="RegistrarEntrega" component={RegistrarEntregaScreen} />
          <Stack.Screen name="RegistrarCobro" component={RegistrarCobroScreen} />
          <Stack.Screen name="NuevoCliente" component={NuevoClienteScreen} />
          <Stack.Screen name="HistorialRuta" component={HistorialRutaScreen} />
        </>
      )}
    </Stack.Navigator>
  );
};

const styles = StyleSheet.create({
  loaderContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
});

export default AppNavigator;
