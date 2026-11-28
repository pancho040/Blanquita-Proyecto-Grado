import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  TouchableOpacity,
  Image,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { useNetwork } from '../../context/NetworkContext';
import { Input } from '../../components/common/Input';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { Card } from '../../components/common/Card';
import { Truck, Wifi, WifiOff, Lock, User, Eye, EyeOff, Sun, Moon } from 'lucide-react-native';

const IS_DEV = typeof __DEV__ !== 'undefined' && Boolean(__DEV__);

export const LoginScreen = () => {
  const { isDark, colors, toggleTema } = useTheme();
  const { login, loading } = useAuth();
  const { isOnline } = useNetwork();

  const [ci, setCi] = useState(IS_DEV ? '7891001' : '');
  const [password, setPassword] = useState(IS_DEV ? 'Chofer123!' : '');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const handleLogin = async () => {
    setErrorMessage('');
    if (!ci.trim()) {
      setErrorMessage('Ingresa tu Cédula de Identidad');
      return;
    }
    if (!password.trim()) {
      setErrorMessage('Ingresa tu contraseña');
      return;
    }

    const result = await login(ci.trim(), password);
    if (!result.success) {
      setErrorMessage(result.message || 'Error al iniciar sesión');
    }
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.keyboardView}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          {/* Barra superior de estado y tema */}
          <View style={styles.statusBar}>
            <Badge
              text={isOnline ? 'Conectado' : 'Sin Señal'}
              variant={isOnline ? 'success' : 'danger'}
              icon={isOnline ? Wifi : WifiOff}
            />
            <TouchableOpacity
              onPress={toggleTema}
              style={[
                styles.themeBtn,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                },
              ]}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel={isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
            >
              {isDark ? (
                <Sun size={18} color={colors.warning} />
              ) : (
                <Moon size={18} color={colors.textSecondary} />
              )}
            </TouchableOpacity>
          </View>

          {/* Identidad Institucional Papelera Blanquita */}
          <View style={styles.brandContainer}>
            <View
              style={[
                styles.logoWrapper,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.primaryBorder,
                },
              ]}
            >
              <Image
                source={require('../../../assets/LogoBlanquita.webp')}
                style={styles.logoImage}
                resizeMode="contain"
              />
            </View>
            <Text style={[styles.brandTitle, { color: colors.text }]}>PAPELERA BLANQUITA</Text>
            <Text style={[styles.brandSubtitle, { color: colors.primaryText }]}>
              Reparto y Distribución
            </Text>
          </View>

          {/* Formulario */}
          <Card style={styles.formCard}>
            {errorMessage ? (
              <View
                style={[
                  styles.errorBox,
                  {
                    backgroundColor: colors.dangerLight,
                    borderColor: colors.dangerBorder,
                    borderLeftColor: colors.danger,
                  },
                ]}
              >
                <Text style={[styles.errorText, { color: colors.danger }]}>{errorMessage}</Text>
              </View>
            ) : null}

            <Input
              label="Cédula de Identidad"
              placeholder="Ej: 7891001"
              value={ci}
              onChangeText={(text) => {
                setCi(text);
                setErrorMessage('');
              }}
              autoCapitalize="none"
              icon={User}
              keyboardType="numeric"
              isNumeric
            />

            <View style={styles.passwordContainer}>
              <Input
                label="Contraseña"
                placeholder="Ingresa tu contraseña"
                value={password}
                onChangeText={(text) => {
                  setPassword(text);
                  setErrorMessage('');
                }}
                secureTextEntry={!showPassword}
                icon={Lock}
                inputStyle={styles.passwordInputPad}
              />
              <TouchableOpacity
                style={styles.eyeButton}
                onPress={() => setShowPassword(!showPassword)}
                accessibilityRole="button"
                accessibilityLabel={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
              >
                {showPassword ? (
                  <EyeOff size={18} color={colors.textMuted} />
                ) : (
                  <Eye size={18} color={colors.textMuted} />
                )}
              </TouchableOpacity>
            </View>

            <Button
              title="Iniciar Turno"
              onPress={handleLogin}
              loading={loading}
              icon={Truck}
              size="large"
              style={styles.submitBtn}
            />
          </Card>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  keyboardView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 20,
  },
  statusBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 20,
  },
  themeBtn: {
    width: 44,
    height: 44,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandContainer: {
    alignItems: 'center',
    marginBottom: 24,
  },
  logoWrapper: {
    width: 84,
    height: 84,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    marginBottom: 12,
  },
  logoImage: {
    width: 64,
    height: 64,
  },
  brandTitle: {
    fontSize: 21,
    fontWeight: '900',
    letterSpacing: 0.8,
  },
  brandSubtitle: {
    fontSize: 13,
    fontWeight: '700',
    marginTop: 3,
  },
  formCard: {
    padding: 20,
    marginBottom: 0,
  },
  errorBox: {
    borderWidth: 1,
    borderLeftWidth: 3,
    padding: 10,
    borderRadius: 4,
    marginBottom: 16,
  },
  errorText: {
    fontSize: 13,
    fontWeight: '600',
  },
  passwordContainer: {
    position: 'relative',
  },
  passwordInputPad: {
    paddingRight: 44,
  },
  eyeButton: {
    position: 'absolute',
    right: 4,
    top: 26,
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitBtn: {
    marginTop: 8,
  },
});

export default LoginScreen;
