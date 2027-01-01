import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import type { CollectionChanges, CollectionDetail, CollectionItem, Game } from "@mygamelist/shared";
import { useState } from "react";
import { api } from "../api.ts";
import { useMessages } from "../i18n.ts";
import { useAction } from "../queries.ts";
import { useToast } from "./Toast.tsx";
import { useDiscardGuard } from "./useDiscardGuard.tsx";
import { VersionsDialog } from "./VersionsDialog.tsx";

/** Edits the versions of one game straight from the collection, or proposes them. */
export function QuickVersions({ collection, item, onClose }: { collection: CollectionDetail; item: CollectionItem; onClose(): void }) {
  const t = useMessages();
  const toast = useToast();
  // As it was when opened: what arrives later must not count as a change made here.
  const [before] = useState(item);
  const [versions, setVersions] = useState<Game[]>(before.versions);
  const [moved, setMoved] = useState<number[]>([]);
  const [note, setNote] = useState("");

  const alternatives = versions.map((v) => v.id);
  const remove = moved.filter((id) => alternatives.includes(id));
  const changed = remove.length > 0 || alternatives.join() !== before.versions.map((v) => v.id).join();
  const changes: CollectionChanges = { ...(remove.length && { remove }), versions: [{ game: before.id, alternatives }] };
  const guard = useDiscardGuard(changed, onClose);
  const finish = () => {
    guard.done();
    onClose();
  };
  const save = useAction(api.saveCollection, finish);
  const propose = useAction(api.propose, () => {
    finish();
    toast(t.proposalSent);
  });

  const others = collection.items.filter((i) => i.id !== before.id && !moved.includes(i.id));
  return (
    <>
      <VersionsDialog
        game={before}
        versions={versions}
        others={others}
        taken={new Set(others.flatMap((i) => i.versions.map((v) => v.id)))}
        onChange={setVersions}
        onMove={(game) => {
          const own = collection.items.find((i) => i.id === game.id)?.versions ?? [];
          setVersions((list) => [...list, game, ...own]);
          setMoved((ids) => [...ids, game.id]);
        }}
        onClose={guard.close}
        footer={!collection.canEdit && <TextField label={t.note} value={note} onChange={(e) => setNote(e.target.value)} slotProps={{ htmlInput: { maxLength: 500 } }} />}
        actions={
          <>
            <Button onClick={guard.close}>{t.cancel}</Button>
            <Button variant="contained" disabled={!changed || save.busy || propose.busy} onClick={() => (collection.canEdit ? save.run(collection.id, changes) : propose.run(collection.id, changes, note))}>
              {collection.canEdit ? t.save : t.send}
            </Button>
          </>
        }
      />
      {guard.dialog}
    </>
  );
}
