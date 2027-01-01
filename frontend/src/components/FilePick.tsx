import type { InputHTMLAttributes } from "react";

export function FilePick({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className={`btn-ghost relative cursor-pointer px-4 py-2 text-xs ${className || ""}`}>
      <input type="file" className="sr-only" {...props} />
      Pilih berkas
    </label>
  );
}
