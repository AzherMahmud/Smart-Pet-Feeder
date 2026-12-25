import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps, ReactNode } from 'react';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView, StyleSheet,
  Switch, Text, TextInput, View, type StyleProp, type TextInputProps, type TextStyle, type ViewStyle,
} from 'react-native';
import { errorText } from '@/lib/api';
import type { Tone } from '@/lib/format';
import { useTheme } from '@/lib/theme';

export type IconName = ComponentProps<typeof Ionicons>['name'];

const SIZES: Record<'hero' | 'title' | 'heading' | 'body' | 'small', TextStyle> = {
  hero: { fontSize: 34, fontWeight: '700', letterSpacing: -0.5, lineHeight: 40 },
  title: { fontSize: 26, fontWeight: '700', letterSpacing: -0.3, lineHeight: 32 },
  heading: { fontSize: 17, fontWeight: '700', lineHeight: 23 },
  body: { fontSize: 16, lineHeight: 23 },
  small: { fontSize: 14, lineHeight: 19 },
};

export function Txt({ size = 'body', soft, bold, color, style, ...rest }: {
  size?: keyof typeof SIZES; soft?: boolean; bold?: boolean; color?: string; style?: StyleProp<TextStyle>;
} & ComponentProps<typeof Text>) {
  const t = useTheme();
  return <Text {...rest} style={[SIZES[size], { color: color ?? (soft ? t.soft : t.ink) }, bold && { fontWeight: '600' }, style]} />;
}

export function Screen({ children, onRefresh, footer }: { children: ReactNode; onRefresh?: () => Promise<void>; footer?: ReactNode }) {
  const t = useTheme();
  const [busy, setBusy] = useState(false);
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: t.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90}>
      <ScrollView
        contentContainerStyle={s.screen} keyboardShouldPersistTaps="handled"
        refreshControl={onRefresh && (
          <RefreshControl refreshing={busy} tintColor={t.primary} colors={[t.primary]}
            onRefresh={async () => { setBusy(true); await onRefresh(); setBusy(false); }} />
        )}>
        {children}
      </ScrollView>
      {footer && <View style={[s.footer, { backgroundColor: t.bg, borderColor: t.line }]}>{footer}</View>}
    </KeyboardAvoidingView>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.card, { backgroundColor: useTheme().card }, style]}>{children}</View>;
}

export function Button({ label, hint, onPress, icon, kind = 'primary', busy, disabled, style }: {
  label: string; hint?: string; // hint: a fuller name for screen readers
  onPress: () => void; icon?: IconName; kind?: 'primary' | 'secondary' | 'danger';
  busy?: boolean; disabled?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  const [bg, fg] = kind === 'primary' ? [t.primary, t.onPrimary] : kind === 'danger' ? [t.criticalBg, t.critical] : [t.sunken, t.ink];
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={hint ?? label} accessibilityState={{ disabled: !!(disabled || busy), busy: !!busy }} disabled={disabled || busy} onPress={onPress}
      style={({ pressed }) => [s.button, { backgroundColor: bg, opacity: disabled ? 0.45 : pressed ? 0.8 : 1 }, style]}>
      {busy ? <ActivityIndicator color={fg} /> : icon && <Ionicons name={icon} size={20} color={fg} />}
      <Text style={[SIZES.body, { color: fg, fontWeight: '600', flexShrink: 1, textAlign: 'center' }]}>{label}</Text>
    </Pressable>
  );
}

export function Field({ label, hint, error, style, ...input }: {
  label: string; hint?: string; error?: string | null; style?: StyleProp<ViewStyle>;
} & Omit<TextInputProps, 'style'>) {
  const t = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View style={[{ gap: 6 }, style]}>
      <Txt size="small" bold>{label}</Txt>
      <TextInput
        accessibilityLabel={label} placeholderTextColor={t.soft} {...input}
        onFocus={() => setFocused(true)} onBlur={(e) => { setFocused(false); input.onBlur?.(e); }}
        style={[SIZES.body, s.input, { color: t.ink, backgroundColor: t.card, borderColor: error ? t.critical : focused ? t.primary : t.line }]} />
      {(error || hint) && <Txt size="small" color={error ? t.critical : t.soft}>{error || hint}</Txt>}
    </View>
  );
}

const TONE_ICON: Record<Tone, IconName> = { good: 'checkmark-circle', warning: 'warning', critical: 'alert-circle', neutral: 'information-circle' };

/** State is always an icon plus words, never colour alone. */
export function Pill({ label, tone, icon }: { label: string; tone: Tone; icon?: IconName }) {
  const t = useTheme();
  return (
    <View style={[s.pill, { backgroundColor: t[`${tone}Bg`] }]}>
      <Ionicons name={icon ?? TONE_ICON[tone]} size={14} color={t[tone]} />
      <Text style={{ color: t[tone], fontSize: 13, fontWeight: '600', flexShrink: 1 }}>{label}</Text>
    </View>
  );
}

export function Notice({ tone, children, action }: { tone: Tone; children: ReactNode; action?: { label: string; onPress: () => void } }) {
  const t = useTheme();
  return (
    <View style={[s.notice, { backgroundColor: t[`${tone}Bg`] }]} accessibilityRole={tone === 'critical' ? 'alert' : undefined}>
      <Ionicons name={TONE_ICON[tone]} size={20} color={t[tone]} style={{ marginTop: 1 }} />
      <View style={{ flex: 1, gap: 8 }}>
        <Txt size="small">{children}</Txt>
        {action && (
          <Pressable accessibilityRole="button" onPress={action.onPress} hitSlop={12}>
            <Txt size="small" bold color={t[tone]}>{action.label}</Txt>
          </Pressable>
        )}
      </View>
    </View>
  );
}

/** A tappable line that leads somewhere, or a plain label and value. */
export function Row({ icon, label, value, onPress, danger, last }: {
  icon?: IconName; label: string; value?: string; onPress?: () => void; danger?: boolean; last?: boolean;
}) {
  const t = useTheme();
  const color = danger ? t.critical : t.ink;
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined} accessibilityLabel={value ? `${label}, ${value}` : label} disabled={!onPress} onPress={onPress}
      style={({ pressed }) => [s.row, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: t.line }, pressed && { opacity: 0.6 }]}>
      {icon && <Ionicons name={icon} size={20} color={danger ? t.critical : t.soft} />}
      <Txt color={color} style={{ flexShrink: 0 }}>{label}</Txt>
      <Txt soft numberOfLines={2} style={{ flex: 1, textAlign: 'right' }}>{value}</Txt>
      {onPress && !danger && <Ionicons name="chevron-forward" size={18} color={t.soft} />}
    </Pressable>
  );
}

export function Toggle({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }) {
  const t = useTheme();
  return (
    <View style={s.toggle}>
      <View style={{ flex: 1 }}>
        <Txt bold>{label}</Txt>
        {hint && <Txt size="small" soft>{hint}</Txt>}
      </View>
      <Switch accessibilityLabel={label} value={value} onValueChange={onChange} trackColor={{ true: t.primary, false: t.line }} thumbColor="#FFFFFF" />
    </View>
  );
}

/** A number with minus and plus buttons. */
export function Stepper({ label, value, onChange, min, max, step = 1, unit = '', wrap, format = String }: {
  label: string; value: number; onChange: (v: number) => void; min: number; max: number;
  step?: number; unit?: string; wrap?: boolean; format?: (v: number) => string;
}) {
  const t = useTheme();
  const go = (d: number) => {
    const next = value + d;
    onChange(next > max ? (wrap ? min : max) : next < min ? (wrap ? max + 1 - step : min) : next);
  };
  const side = (icon: IconName, d: number, name: string) => (
    <Pressable accessibilityRole="button" accessibilityLabel={`${name} ${label}`} onPress={() => go(d)}
      style={({ pressed }) => [s.step, { backgroundColor: t.sunken, opacity: pressed ? 0.6 : 1 }]}>
      <Ionicons name={icon} size={20} color={t.ink} />
    </Pressable>
  );
  return (
    <View style={s.toggle}>
      <Txt bold style={{ flex: 1 }}>{label}</Txt>
      {side('remove', -step, 'Decrease')}
      <Txt bold style={{ minWidth: 62, textAlign: 'center', fontVariant: ['tabular-nums'] }}>{format(value)}{unit}</Txt>
      {side('add', step, 'Increase')}
    </View>
  );
}

export function Segments<T extends string>({ options, value, onChange }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  const t = useTheme();
  return (
    <View style={[s.segments, { backgroundColor: t.sunken }]}>
      {options.map((o) => (
        <Pressable key={o.value} accessibilityRole="tab" accessibilityState={{ selected: o.value === value }} onPress={() => onChange(o.value)}
          style={[s.segment, o.value === value && { backgroundColor: t.card }]}>
          <Txt size="small" bold soft={o.value !== value}>{o.label}</Txt>
        </Pressable>
      ))}
    </View>
  );
}

export function Loading() {
  const t = useTheme();
  return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 40, backgroundColor: t.bg }}><ActivityIndicator size="large" color={t.primary} /></View>;
}

/** Runs one action at a time and keeps its error text for showing on screen. */
export function useAction() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async (name: string, action: () => Promise<unknown>) => {
    setBusy(name);
    setError(null);
    try { await action(); return true; } catch (e) { setError(errorText(e)); return false; } finally { setBusy(null); }
  }, []);
  return { busy, error, run, setError };
}

export function confirm(title: string, message: string, action: string, onYes: () => void) {
  if (Platform.OS === 'web') { if (window.confirm(`${title}\n\n${message}`)) onYes(); return; }
  Alert.alert(title, message, [{ text: 'Cancel', style: 'cancel' }, { text: action, style: 'destructive', onPress: onYes }]);
}

const s = StyleSheet.create({
  screen: { padding: 16, gap: 16, paddingBottom: 40, width: '100%', maxWidth: 640, alignSelf: 'center' },
  footer: { padding: 16, borderTopWidth: StyleSheet.hairlineWidth },
  card: { borderRadius: 20, padding: 16, gap: 12 },
  button: { minHeight: 50, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 12, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center' },
  input: { borderWidth: 1.5, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, minHeight: 50 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 99, paddingHorizontal: 10, paddingVertical: 4, alignSelf: 'flex-start' },
  notice: { flexDirection: 'row', gap: 10, borderRadius: 14, padding: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 50, paddingVertical: 8 },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 },
  step: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  segments: { flexDirection: 'row', borderRadius: 12, padding: 4 },
  segment: { flex: 1, minHeight: 38, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
});
