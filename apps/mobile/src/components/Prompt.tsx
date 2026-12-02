import { useState } from 'react';
import { Modal, Pressable, TextInput, View } from 'react-native';
import { useApp } from '../lib/app';
import { radius, space } from '../lib/theme';
import { Button, Heading } from './ui';

export interface PromptRequest {
  title: string;
  initial?: string;
  onSubmit: (value: string) => void;
}

/** Asks for one line of text. Alert.prompt does the same, but only on iOS. */
export function Prompt({ request, onClose }: { request: PromptRequest | null; onClose: () => void }) {
  const { colors, t } = useApp();
  const [value, setValue] = useState('');
  // A new request starts from its initial value (React's "adjust state on prop change").
  const [shown, setShown] = useState(request);
  if (request !== shown) {
    setShown(request);
    setValue(request?.initial ?? '');
  }

  const submit = () => {
    if (!value.trim()) return;
    request?.onSubmit(value.trim());
    onClose();
  };

  return (
    <Modal visible={!!request} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable
        accessibilityLabel={t.cancel}
        onPress={onClose}
        style={{ flex: 1, justifyContent: 'center', padding: space(5), backgroundColor: 'rgba(0,0,0,0.5)' }}
      >
        <Pressable style={{ backgroundColor: colors.panel, borderRadius: radius.lg, padding: space(5), gap: space(4) }}>
          <Heading>{request?.title}</Heading>
          <TextInput
            accessibilityLabel={request?.title}
            autoFocus
            value={value}
            onChangeText={setValue}
            onSubmitEditing={submit}
            maxLength={100}
            style={{
              minHeight: 48,
              paddingHorizontal: space(3),
              borderRadius: radius.md,
              backgroundColor: colors.canvas,
              color: colors.text,
              fontSize: 16,
            }}
          />
          <View style={{ flexDirection: 'row', gap: space(3), justifyContent: 'flex-end' }}>
            <Button label={t.cancel} kind="ghost" onPress={onClose} />
            <Button label={t.ok} onPress={submit} disabled={!value.trim()} />
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
