import React, { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useAuth } from "./AuthContext";
import { createAuthSubmission, validateCredentials, type Credentials } from "./authForm";
import { PrimaryButton, SecondaryButton } from "./components";
import { colors, radii, sizes, spacing, typography } from "./theme";

export const LoginScreen = ({ onSwitchToRegister }: { onSwitchToRegister: () => void }) =>
  <AuthForm registering={false} onSwitch={onSwitchToRegister} />;

export const RegisterScreen = ({ onSwitchToLogin }: { onSwitchToLogin: () => void }) =>
  <AuthForm registering onSwitch={onSwitchToLogin} />;

function AuthForm({ registering, onSwitch }: { registering: boolean; onSwitch: () => void }) {
  const { login, register } = useAuth();
  const [fields, setFields] = useState<Credentials>({ email: "", password: "", confirmation: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [submit] = useState(createAuthSubmission);
  const action = registering ? "Register" : "Log in";

  function handleSubmit() {
    const problem = validateCredentials(fields, registering);
    setError(problem);
    if (problem) return;
    void submit(fields, registering ? register : login, setBusy, (next, message) => {
      setFields(next);
      setError(message);
    });
  }

  function input(field: keyof Credentials, label: string) {
    const email = field === "email";
    const last = registering ? field === "confirmation" : field === "password";
    return (
      <View style={styles.group}>
        <Text style={typography.secondary}>{label}</Text>
        {registering && field === "password" && <Text style={typography.caption}>Use at least 8 characters.</Text>}
        <TextInput accessibilityLabel={label} editable={!busy} value={fields[field]}
          style={styles.input} autoCapitalize="none" autoCorrect={false}
          autoComplete={email ? "email" : registering ? "new-password" : "current-password"}
          keyboardType={email ? "email-address" : "default"} secureTextEntry={!email}
          onChangeText={value => {
            setFields(current => ({ ...current, [field]: value }));
            setError(null);
          }}
          onSubmitEditing={last ? handleSubmit : undefined} />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
        <Text accessibilityRole="header" style={styles.brand}>SmartMeal</Text>
        <Text accessibilityRole="header" style={styles.title}>{action}</Text>
        {input("email", "Email")}
        {input("password", "Password")}
        {registering && input("confirmation", "Confirm password")}
        {error && <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={styles.error}>{error}</Text>}
        <PrimaryButton label={action} loading={busy} onPress={handleSubmit}
          accessibilityLabel={busy ? (registering ? "Registering" : "Logging in") : action} />
        <SecondaryButton label={registering ? "Already have an account? Log in" : "Don't have an account? Register"}
          disabled={busy} onPress={onSwitch} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { flexGrow: 1, justifyContent: "center", padding: spacing.lg, gap: spacing.md },
  brand: { ...typography.pageTitle, textAlign: "center" },
  title: { ...typography.sectionTitle, textAlign: "center" },
  group: { gap: spacing.xs },
  input: { ...typography.body, backgroundColor: colors.surface, borderRadius: radii.input,
    minHeight: sizes.inputHeight, paddingHorizontal: spacing.md, borderColor: colors.border, borderWidth: 1 },
  error: { ...typography.secondary, color: colors.error },
});
