import { Modal, Pressable, StyleSheet, Text, View } from "react-native";

import { BottomSheet, SheetHeader } from "@/components/hami-primitives";
import { useColors } from "@/hooks/use-colors";
import { radius, spacing } from "@/lib/design-tokens";

export const QUICK_REACTIONS = ["❤️", "😂", "😮", "😢", "🙏", "👏"];

const PICKER_EMOJI = [
  "😀", "😁", "😂", "🤣", "😊", "😍", "😘", "🥰",
  "😎", "🤩", "😜", "😝", "🤗", "🤔", "😐", "🙄",
  "😏", "😴", "🤯", "😱", "😳", "🥺", "😢", "😭",
  "😤", "😡", "🤬", "🥱", "😷", "🤒", "🤕", "🤮",
  "❤️", "🧡", "💛", "💚", "💙", "💜", "🖤", "🤍",
  "💔", "💕", "💖", "💘", "💝", "💞", "💟", "❣️",
  "👍", "👎", "👏", "🙌", "🙏", "🤝", "👋", "✌️",
  "🤞", "👌", "👀", "🧠", "💪", "🎉", "🎂", "🎁",
  "🌹", "🌸", "🌙", "⭐", "✨", "🔥", "☕", "🍜",
];

export function EmojiPicker({ visible, onClose, onPick }: { visible: boolean; onClose: () => void; onPick: (emoji: string) => void }) {
  const colors = useColors();
  if (!visible) return null;
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <BottomSheet>
        <SheetHeader eyebrow="PICK AN EMOJI" title="Emojis" onClose={onClose} />
        <View style={styles.grid}>
          {PICKER_EMOJI.map((emoji) => (
            <Pressable
              key={emoji}
              accessibilityRole="button"
              accessibilityLabel={`Emoji ${emoji}`}
              onPress={() => {
                onPick(emoji);
                onClose();
              }}
              style={({ pressed }) => [styles.cell, { backgroundColor: pressed ? colors.soft : "transparent" }]}
            >
              <Text style={styles.glyph}>{emoji}</Text>
            </Pressable>
          ))}
        </View>
      </BottomSheet>
    </Modal>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", paddingBottom: spacing.lg },
  cell: { width: "12.5%", aspectRatio: 1, borderRadius: radius.sm, alignItems: "center", justifyContent: "center" },
  glyph: { fontSize: 26 },
});
