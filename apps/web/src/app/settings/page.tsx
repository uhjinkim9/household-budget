"use client";
import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Sidebar } from "@/components/layout/Sidebar";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { currentProfileQuery, profileApi, type Profile } from "@/lib/profile-api";
import { DataExportCard } from "@/components/settings/DataExportCard";
import { DeleteAccountCard } from "@/components/settings/DeleteAccountCard";
import { readLargeText, saveLargeText } from "@/lib/text-size";
import s from "./page.module.scss";
import toastStyles from "@/components/ui/TransactionCreatedToast.module.scss";
export default function SettingsPage() {
  const queryClient = useQueryClient();
  const [largeText, setLargeText] = useState(false);
  useEffect(() => setLargeText(readLargeText()), []);
  const [profile, setProfile] = useState<Profile | null>(null),
    [image, setImage] = useState<string | null>(null),
    [error, setError] = useState(""),
    [message, setMessage] = useState<{ text: string } | null>(null),
    [loading, setLoading] = useState(false),
    fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    queryClient
      .fetchQuery(currentProfileQuery)
      .then((p) => {
        setProfile(p);
        setImage(p.profileImageUrl);
      })
      .catch((e) => setError(e.message));
  }, [queryClient]);
  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(null), 4000);
    return () => window.clearTimeout(timer);
  }, [message]);

  function applyProfile(updated: Profile) {
    setProfile(updated);
    setImage(updated.profileImageUrl);
    const stored = JSON.parse(localStorage.getItem("budget-user") ?? "{}");
    localStorage.setItem("budget-user", JSON.stringify({ ...stored, ...updated }));
    queryClient.setQueryData(currentProfileQuery.queryKey, updated);
  }

  async function selectImage(e: ChangeEvent<HTMLInputElement>) {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = "";
    if (!file || !profile || loading) return;
    setError("");
    setMessage(null);
    if (!file.type.startsWith("image/")) {
      setError("이미지 파일만 선택할 수 있습니다.");
      return;
    }
    setLoading(true);
    try {
      const image = await resizeAvatar(file);
      applyProfile(await profileApi.update({ name: profile.name, profileImageUrl: image }));
      setMessage({ text: "프로필 사진을 업로드했어요." });
    } catch (error) {
      setError(error instanceof Error ? error.message : "사진을 저장하지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!profile || loading) return;
    const form = e.currentTarget;
    const data = new FormData(form);
    const name = String(data.get("name") ?? "").trim();
    const newPassword = String(data.get("newPassword") ?? "");
    const confirm = String(data.get("passwordConfirm") ?? "");
    setError("");
    setMessage(null);
    if (newPassword !== confirm) {
      setError("새 비밀번호가 서로 일치하지 않습니다.");
      return;
    }
    if (name === profile.name && image === profile.profileImageUrl && !newPassword) {
      setMessage({ text: "변경사항이 없어요." });
      return;
    }
    setLoading(true);
    try {
      applyProfile(await profileApi.update({
        name,
        profileImageUrl: image,
        currentPassword: String(data.get("currentPassword") ?? "") || undefined,
        newPassword: newPassword || undefined,
      }));
      for (const field of ["currentPassword", "newPassword", "passwordConfirm"]) {
        const input = form.elements.namedItem(field);
        if (input instanceof HTMLInputElement) input.value = "";
      }
      setMessage({ text: "프로필을 저장했어요." });
    } catch (error) {
      setError(error instanceof Error ? error.message : "저장하지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }
  if (!profile)
    return (
      <div className={s.shell}>
        <Sidebar />
        <main className={s.state}>{error || "프로필을 불러오고 있어요…"}</main>
      </div>
    );
  return (
    <div className={s.shell}>
      <Sidebar />
      <main>
        <header className="page-heading settings-heading">
          <p>환경설정</p>
          <h1>내 프로필</h1>
          <span>계정 정보와 프로필 이미지를 관리하세요.</span>
        </header>
        <form className={s.card} onSubmit={submit}>
          {error && <p className={s.error}>{error}</p>}

          <section className={s.avatarSection}>
            <div className={s.avatar}>
              {image ? (
                <img src={image} alt="프로필 미리보기" />
              ) : (
                <span>{profile.name.slice(0, 1)}</span>
              )}
            </div>
            <div>
              <b>프로필 이미지</b>
              <p>
                정사각형 이미지를 권장해요. 업로드 시 자동으로 크기를 줄입니다.
              </p>
              <div className={s.imageActions}>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={loading}
                  onClick={() => fileRef.current?.click()}
                >
                  이미지 선택
                </Button>
                {image && (
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={loading}
                    onClick={() => setImage(null)}
                  >
                    삭제
                  </Button>
                )}
              </div>
              <input
                ref={fileRef}
                className={s.file}
                type="file"
                accept="image/*"
                onChange={selectImage}
              />
            </div>
          </section>
          <div className={s.divider} />
          <section className={s.fields}>
            <FormField label="이메일">
              <Input value={profile.email} disabled />
            </FormField>
            <FormField label="이름">
              <Input
                name="name"
                defaultValue={profile.name}
                minLength={2}
                required
              />
            </FormField>
          </section>
          <div className={s.divider} />
          <section>
            <h2>비밀번호 변경</h2>
            <p className={s.description}>
              변경하지 않으려면 아래 항목은 비워두세요.
            </p>
            <div className={s.fieldsCol}>
              <FormField label="현재 비밀번호">
                <Input
                  name="currentPassword"
                  type="password"
                  autoComplete="current-password"
                />
              </FormField>
              <FormField label="새 비밀번호" hint="8자 이상 입력해주세요.">
                <Input
                  name="newPassword"
                  type="password"
                  minLength={8}
                  autoComplete="new-password"
                />
              </FormField>
              <FormField label="새 비밀번호 확인">
                <Input
                  name="passwordConfirm"
                  type="password"
                  minLength={8}
                  autoComplete="new-password"
                />
              </FormField>
            </div>
          </section>
          <footer>
            <Button disabled={loading}>
              {loading ? "저장 중…" : "변경사항 저장"}
            </Button>
          </footer>
          <div className={s.divider} />
          <section aria-labelledby="display-settings">
            <h2 id="display-settings">화면 표시</h2>
            <Checkbox
              role="switch"
              checked={largeText}
              onChange={(event) => {
                const enabled = event.target.checked;
                setLargeText(enabled);
                saveLargeText(enabled);
              }}
            >
              큰 글자 모드
              <small>이 기기에서 글씨를 더 크게 표시해요.</small>
            </Checkbox>
          </section>
        </form>
        <DataExportCard />
        <DeleteAccountCard />
        {message && (
          <div className={toastStyles.toast} role="status">
            <b>{message.text}</b>
          </div>
        )}
      </main>
    </div>
  );
}
function resizeAvatar(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("이미지를 읽지 못했습니다."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("이미지를 처리하지 못했습니다."));
      img.onload = () => {
        const size = 256,
          canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d")!,
          crop = Math.min(img.width, img.height),
          x = (img.width - crop) / 2,
          y = (img.height - crop) / 2;
        ctx.drawImage(img, x, y, crop, crop, 0, 0, size, size);
        resolve(canvas.toDataURL("image/jpeg", 0.82));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
