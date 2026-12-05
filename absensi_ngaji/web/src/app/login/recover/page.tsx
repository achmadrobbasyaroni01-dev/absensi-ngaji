"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Alert, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label } from "@/components/ui";
import { recoverPassword, findAccountByUsername } from "@/lib/backup";

type Step = "lookup" | "confirm" | "done";

export default function LoginRecoverPage() {
  const router = useRouter();
  const [step, setStep] = useState<Step>("lookup");
  const [username, setUsername] = useState("");
  const [user, setUser] = useState<{ id: string; username: string; name: string; kelas_id: string } | null>(null);
  const [konfirmasi, setKonfirmasi] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function goToLogin() {
    router.push("/login");
  }

  async function handleLookup(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const found = await findAccountByUsername(username);
      if (!found) {
        setError("Username tidak ditemukan");
        setStep("lookup");
        return;
      }
      setUser({ id: found.id, username: found.username, name: found.name, kelas_id: found.kelas_id });
      setKonfirmasi(username.trim().toLowerCase());
      setStep("confirm");
    } catch {
      setError("Username tidak ditemukan");
      setStep("lookup");
    } finally {
      setBusy(false);
    }
  }

  async function handleRecover(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (konfirmasi.trim().toLowerCase() !== username.trim().toLowerCase()) {
      setError("Konfirmasi password tidak cocok");
      return;
    }
    setBusy(true);
    try {
      await recoverPassword({
        username: username,
        newPassword: newPassword,
        confirmPassword: confirmPassword,
      });
      setStep("done");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Backup lokal sebelum pemulihan tidak dapat dibaca; pemulihan dibatalkan");
      setStep("confirm");
    } finally {
      setBusy(false);
    }
  }

  if (step === "done") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12">
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle>Done</CardTitle>
            <CardDescription>Password lokal berhasil diperbarui. Silakan login kembali dengan password baru.</CardDescription>
          </CardHeader>
          <CardContent>
            <Alert>Password lokal berhasil diperbarui. Silakan login kembali dengan password baru.</Alert>
            <Button className="mt-4 w-full" onClick={goToLogin}>Ke Halaman Login</Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>Pemulihan Akun Lokal</CardTitle>
          <CardDescription>{step === "lookup" ? "Masukkan username untuk memulihkan akses akun lokal." : "Konfirmasi username sebelum memperbarui password baru."}</CardDescription>
        </CardHeader>
        <CardContent>
          {step === "lookup" ? (
            <form onSubmit={handleLookup} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="username">Username</Label>
                <Input id="username" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="username" autoComplete="username" required />
              </div>
              <Alert variant="warning">Pemulihan memerlukan akses ke browser/perangkat tempat akun lokal tersimpan. Pemulihan hanya membuktikan akses ke perangkat ini, bukan identitas pemilik akun.</Alert>
              {error ? <Alert>{error}</Alert> : null}
              <Button type="submit" disabled={busy}>Lanjutkan Pemulihan</Button>
            </form>
          ) : (
            <form onSubmit={handleRecover} className="space-y-4">
              <div className="rounded-md border border-slate-200 bg-slate-50 p-3 text-sm">Username: {user?.username} - {user?.name}</div>
              <div className="space-y-2">
                <Label htmlFor="konfirmasi">Konfirmasi username</Label>
                <Input id="konfirmasi" value={konfirmasi} onChange={(e) => setKonfirmasi(e.target.value)} required />
              </div>
              <div className="space-y-2">
                <Label htmlFor="new-password">Password baru</Label>
                <Input id="new-password" type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} autoComplete="new-password" required />
              </div>
              <div className="space-y-2">
                <Label htmlFor="confirm-password">Konfirmasi password</Label>
                <Input id="confirm-password" type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} autoComplete="new-password" required />
              </div>
              <Alert variant="warning">Pemulihan memerlukan akses ke browser/perangkat tempat akun lokal tersimpan. Pemulihan hanya membuktikan akses ke perangkat ini, bukan identitas pemilik akun.</Alert>
              {error ? <Alert>{error}</Alert> : null}
              <div className="flex gap-2">
                <Button type="button" variant="secondary" onClick={() => { setStep("lookup"); setError(null); }}>Kembali</Button>
                <Button type="submit" disabled={busy}>Perbarui Password</Button>
              </div>
            </form>
          )}
          <div className="mt-6 text-center">
            <Link href="/login" className="text-sm font-medium text-emerald-700 hover:underline">Kembali ke halaman login</Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
