import React, { useState } from "react";
import { StyleSheet, Text, View, TextInput, TouchableOpacity, ActivityIndicator, Alert } from "react-native";
import { useAuth } from "./AuthContext";
import {fontFamilies,  colors, radii, sizes, spacing } from "./theme";

export const LoginScreen: React.FC<{ onSwitchToRegister: () => void }> = ({ onSwitchToRegister }) => {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const { login, isLoading } = useAuth();

  const handleLogin = async () => {
    if (!email || !password) {
      Alert.alert("Error", "Please enter email and password");
      return;
    }

    try {
      await login(email, password);
    } catch (error) {
      Alert.alert("Login Failed", error instanceof Error ? error.message : "Unknown error");
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>SmartMeal</Text>
      <Text style={styles.subtitle}>Login</Text>

      <TextInput
        style={styles.input}
        placeholder="Email"
        placeholderTextColor="#999"
        value={email}
        onChangeText={setEmail}
        editable={!isLoading}
        keyboardType="email-address"
        autoCapitalize="none"
      />

      <TextInput
        style={styles.input}
        placeholder="Password"
        placeholderTextColor="#999"
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        editable={!isLoading}
      />

      <TouchableOpacity style={styles.button} onPress={handleLogin} disabled={isLoading}>
        {isLoading ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <Text style={styles.buttonText}>Login</Text>
        )}
      </TouchableOpacity>

      <TouchableOpacity onPress={onSwitchToRegister} disabled={isLoading}>
        <Text style={styles.link}>Don''t have an account? Register</Text>
      </TouchableOpacity>
    </View>
  );
};

export const RegisterScreen: React.FC<{ onSwitchToLogin: () => void }> = ({ onSwitchToLogin }) => {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const { register, isLoading } = useAuth();

  const handleRegister = async () => {
    if (!email || !password || !confirmPassword) {
      Alert.alert("Error", "Please fill in all fields");
      return;
    }

    if (password !== confirmPassword) {
      Alert.alert("Error", "Passwords do not match");
      return;
    }

    if (password.length < 8) {
      Alert.alert("Error", "Password must be at least 8 characters");
      return;
    }

    try {
      await register(email, password);
    } catch (error) {
      Alert.alert("Registration Failed", error instanceof Error ? error.message : "Unknown error");
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>SmartMeal</Text>
      <Text style={styles.subtitle}>Register</Text>

      <TextInput
        style={styles.input}
        placeholder="Email"
        placeholderTextColor="#999"
        value={email}
        onChangeText={setEmail}
        editable={!isLoading}
        keyboardType="email-address"
        autoCapitalize="none"
      />

      <TextInput
        style={styles.input}
        placeholder="Password (min 8 characters)"
        placeholderTextColor="#999"
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        editable={!isLoading}
      />

      <TextInput
        style={styles.input}
        placeholder="Confirm Password"
        placeholderTextColor="#999"
        value={confirmPassword}
        onChangeText={setConfirmPassword}
        secureTextEntry
        editable={!isLoading}
      />

      <TouchableOpacity style={styles.button} onPress={handleRegister} disabled={isLoading}>
        {isLoading ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <Text style={styles.buttonText}>Register</Text>
        )}
      </TouchableOpacity>

      <TouchableOpacity onPress={onSwitchToLogin} disabled={isLoading}>
        <Text style={styles.link}>Already have an account? Login</Text>
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.lg },
  title: { fontSize: 34, lineHeight: 40, fontWeight: '800', fontFamily: fontFamilies.extraBold, marginBottom: spacing.xs, color: colors.textPrimary },
  subtitle: { fontSize: sizes.sectionTitle, fontWeight: '700', fontFamily: fontFamilies.bold, marginBottom: spacing.lg, color: colors.textSecondary },
  input: { width: '100%', borderWidth: 1, borderColor: colors.border, borderRadius: radii.input, minHeight: 52, paddingHorizontal: spacing.md, paddingVertical: 12, marginBottom: spacing.sm, fontFamily: fontFamilies.bold, fontSize: sizes.body, color: colors.textPrimary, backgroundColor: colors.surface },
  button: { width: '100%', backgroundColor: colors.textPrimary, borderRadius: radii.input, minHeight: 52, paddingVertical: 14, alignItems: 'center', justifyContent: 'center', marginTop: spacing.sm },
  buttonText: { color: colors.inverseText, fontFamily: fontFamilies.bold, fontSize: sizes.body, fontWeight: '700' },
  link: { color: colors.accent, fontFamily: fontFamilies.bold, fontSize: sizes.secondary, fontWeight: '700', marginTop: spacing.md, minHeight: 48, textAlignVertical: 'center' },
});