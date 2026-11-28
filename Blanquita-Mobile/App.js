import React from 'react';
import { StatusBar } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NavigationContainer } from '@react-navigation/native';
import { ThemeProvider, useTheme } from './src/context/ThemeContext';
import { NetworkProvider } from './src/context/NetworkContext';
import { LocationProvider } from './src/context/LocationContext';
import { AuthProvider } from './src/context/AuthContext';
import { RutaProvider } from './src/context/RutaContext';
import { NotificacionesProvider } from './src/context/NotificacionesContext';
import { AppNavigator, linkingConfig } from './src/navigation/AppNavigator';
import { ActualizacionRequeridaModal } from './src/components/common/ActualizacionRequeridaModal';
import { InAppNotificationBanner } from './src/components/common/InAppNotificationBanner';

const AppContent = () => {
  const { isDark, colors, navigationTheme } = useTheme();

  return (
    <>
      <StatusBar
        barStyle={isDark ? 'light-content' : 'dark-content'}
        backgroundColor={colors.background}
        translucent={false}
      />
      <NavigationContainer theme={navigationTheme} linking={linkingConfig}>
        <NetworkProvider>
          <LocationProvider>
            <AuthProvider>
              <NotificacionesProvider>
                <RutaProvider>
                  <AppNavigator />
                  <ActualizacionRequeridaModal />
                  <InAppNotificationBanner />
                </RutaProvider>
              </NotificacionesProvider>
            </AuthProvider>
          </LocationProvider>
        </NetworkProvider>
      </NavigationContainer>
    </>
  );
};

export default function App() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <AppContent />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
