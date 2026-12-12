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
import { WifiOff, Lock, User, Eye, EyeOff, Sun, Moon } from 'lucide-react-native';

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
      setErrorMessage('Ingresa tu Carnet de Identidad');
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
          {/* Barra superior: solo muestra alerta si no hay señal + toggle de tema */}
          <View style={styles.statusBar}>
            {!isOnline ? (
              <Badge text="Sin Señal" variant="danger" icon={WifiOff} />
            ) : (
              <View />
            )}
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

          {/* Identidad Papelera Blanquita */}
          <View style={styles.brandContainer}>
            <Image
              source={require('../../../assets/LogoBlanquita.webp')}
              style={styles.logoImage}
              resizeMode="contain"
            />
            <Text style={[styles.brandTitle, { color: colors.text }]}>Papelera Blanquita</Text>
            <Text style={[styles.brandSubtitle, { color: colors.primaryText }]}>
              App de Reparto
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
                  },
                ]}
              >
                <Text style={[styles.errorText, { color: colors.danger }]}>{errorMessage}</Text>
              </View>
            ) : null}

            <Input
              label="Carnet de Identidad"
              placeholder="Ej. 7891001"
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
              title="Iniciar Sesión"
              onPress={handleLogin}
              loading={loading}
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
  logoImage: {
    width: 108,
    height: 108,
    marginBottom: 12,
  },
  brandTitle: {
    fontSize: 22,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  brandSubtitle: {
    fontSize: 14,
    fontWeight: '600',
    marginTop: 4,
  },
  formCard: {
    padding: 20,
    marginBottom: 0,
  },
  errorBox: {
    borderWidth: 1,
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
