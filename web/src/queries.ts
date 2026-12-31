import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useToast } from "./components/Toast.tsx";

/** A mutation that reloads whatever is on screen and reports errors in a toast. */
export function useAction<A extends unknown[], R>(fn: (...args: A) => Promise<R>, onDone?: (result: R) => void) {
  const client = useQueryClient();
  const toast = useToast();
  const mutation = useMutation({
    mutationFn: (args: A) => fn(...args),
    onSuccess: async (result) => {
      await client.invalidateQueries();
      onDone?.(result);
    },
    onError: (e) => toast(e.message),
  });
  return { run: (...args: A) => mutation.mutate(args), busy: mutation.isPending };
}
