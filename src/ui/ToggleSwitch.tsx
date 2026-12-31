import { Switch } from "nsh/base";
import { Haptics } from "nsh/mobile";

export function ToggleSwitch(props: {
  checked: boolean;
  disabled?: boolean;
  testID?: string;
  accessibilityLabel?: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <Switch
      testID={props.testID}
      checked={props.checked}
      disabled={props.disabled}
      accessibilityLabel={props.accessibilityLabel}
      onChange={({ checked }) => {
        Haptics.selection();
        props.onChange(checked);
      }}
      trackClass="h-6 w-11 rounded-full bg-muted p-0.5 transition-colors checked:bg-primary disabled:opacity-40"
      thumbClass="h-5 w-5 rounded-full bg-foreground transition-transform checked:translate-x-5"
    />
  );
}
