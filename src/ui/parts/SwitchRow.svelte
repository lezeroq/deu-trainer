<script lang="ts">
  // A switch with its label and an optional note under it (app.js's switchRow): the whole row toggles it. `rest`
  // carries the hooks a caller adds to the field (data-set, data-group on Sets).
  interface Props {
    id: string;
    label: string;
    note?: string;
    on: boolean;
    disabled?: boolean;
    onchange: (on: boolean) => void;
    [attr: `data-${string}`]: string | undefined;
  }

  let { id, label, note, on, disabled = false, onchange, ...rest }: Props = $props();
</script>

<label class="switch-row{disabled ? ' disabled' : ''}">
  <span>
    <b>{label}</b>{#if note}<small>{note}</small>{/if}
  </span><input
    type="checkbox"
    class="switch"
    {id}
    checked={on}
    {disabled}
    {...rest}
    onchange={(e) => onchange(e.currentTarget.checked)}
  />
</label>
