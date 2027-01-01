"use client";

import { useRef, useState, type ChangeEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { request } from "@/lib/http";
import { workspaceSettingsApi } from "@/lib/workspace-settings-api";
import {
  EXPORT_IMPORT_MAX_FILE_BYTES,
  exportImportErrorMessage,
  formatFileSizeLimit,
  importResultDetails,
  importResultMessage,
  parseExportFile,
  type ExportImportResult,
} from "@/lib/export-import";
import s from "./DataExportCard.module.scss";

const FILE_LIMIT_LABEL = formatFileSizeLimit(EXPORT_IMPORT_MAX_FILE_BYTES);

export function DataExportCard() {
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { data: workspace } = useQuery({
    queryKey: ["active-workspace"],
    queryFn: api.getOrCreateWorkspace,
  });
  const [isExporting, setIsExporting] = useState(false);
  const [exportMessage, setExportMessage] = useState("");
  const [exportFailed, setExportFailed] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [importMessage, setImportMessage] = useState("");
  const [importFailed, setImportFailed] = useState(false);
  const [importResult, setImportResult] = useState<ExportImportResult | null>(
    null,
  );

  const canImport = Boolean(workspace) && workspace?.role !== "VIEWER";
  const busy = isExporting || isImporting;

  async function download() {
    if (!workspace || busy) return;
    setIsExporting(true);
    setExportMessage("");
    setExportFailed(false);
    let objectUrl: string | null = null;
    try {
      const blob = await workspaceSettingsApi.exportData(workspace.id, "json");
      const today = new Intl.DateTimeFormat("sv-SE", {
        timeZone: "Asia/Seoul",
      }).format(new Date());
      objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = `${workspace.name}-${today}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setExportMessage("가계 데이터를 JSON 파일로 내보냈어요.");
    } catch (error) {
      setExportFailed(true);
      setExportMessage(
        error instanceof Error && error.message
          ? error.message
          : "데이터를 내보내지 못했어요. 잠시 후 다시 시도해 주세요.",
      );
    } finally {
      const createdUrl = objectUrl;
      if (createdUrl) {
        window.setTimeout(() => URL.revokeObjectURL(createdUrl), 1_000);
      }
      setIsExporting(false);
    }
  }

  async function importFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // 같은 파일을 다시 고를 수 있도록 input 값을 비운다.
    event.target.value = "";
    if (!file || !workspace || !canImport) return;
    setImportMessage("");
    setImportFailed(false);
    setImportResult(null);
    if (file.size === 0) {
      setImportFailed(true);
      setImportMessage(
        "빈 파일이에요. 씀씀이표에서 내보낸 JSON 파일을 선택해 주세요.",
      );
      return;
    }
    if (file.size > EXPORT_IMPORT_MAX_FILE_BYTES) {
      setImportFailed(true);
      setImportMessage(
        `파일이 너무 커요. ${FILE_LIMIT_LABEL} 이하의 JSON 파일을 선택해 주세요.`,
      );
      return;
    }
    setIsImporting(true);
    try {
      const payload = parseExportFile(await file.text());
      const result = await request<ExportImportResult>(
        `/workspaces/${workspace.id}/import`,
        { method: "POST", body: JSON.stringify(payload) },
        60_000,
      );
      setImportResult(result);
      setImportMessage(
        `가계 데이터를 가져왔어요. ${importResultMessage(result)}`,
      );
      // 거래·대시보드·설정 등 화면에 떠 있는 모든 가계 데이터를 다시 불러온다.
      void queryClient.invalidateQueries();
    } catch (error) {
      setImportFailed(true);
      setImportMessage(exportImportErrorMessage(error));
    } finally {
      setIsImporting(false);
    }
  }

  return (
    <section
      id="data-export"
      className={s.card}
      aria-labelledby="data-export-title"
    >
      <p className={s.eyebrow}>DATA</p>
      <h2 id="data-export-title">데이터 내보내기 · 가져오기</h2>
      <p className={s.lead}>
        {workspace
          ? `'${workspace.name}' 가계의 거래 내역·카테고리·결제 수단·저축·대출·날짜 메모를 JSON 파일 하나로 내보내고, 그 파일로 다른 가계나 새 가계에 다시 불러올 수 있어요.`
          : "가계 정보를 불러오고 있어요…"}
      </p>
      <p className={s.note}>
        비밀번호, Discord 웹훅 주소, 구성원 정보처럼 민감한 설정은 파일에 담기지
        않아요.
      </p>

      <div className={s.block}>
        <div>
          <b>내보내기</b>
          <p>
            현재 가계의 기록을 JSON 파일로 내려받아요. 조회 권한만 있어도 내보낼
            수 있어요.
          </p>
        </div>
        <button
          type="button"
          disabled={!workspace || busy}
          onClick={() => void download()}
          className={s.actionButton}
        >
          {isExporting ? "내보내는 중…" : "데이터 내보내기 (JSON)"}
        </button>
        {exportMessage && (
          <p
            role={exportFailed ? "alert" : "status"}
            className={exportFailed ? s.error : s.success}
          >
            {exportMessage}
          </p>
        )}
      </div>

      <div className={s.block}>
        <div>
          <b>가져오기</b>
          <p>
            내보낸 JSON 파일을 고르면 새 항목만 추가하고 이미 있는 항목은
            건너뛰어요. 같은 파일을 다시 가져와도 중복으로 쌓이지 않아요.
          </p>
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          className={s.file}
          aria-label="가져올 JSON 파일 선택"
          onChange={(event) => void importFile(event)}
        />
        <button
          type="button"
          disabled={!workspace || !canImport || busy}
          onClick={() => fileInputRef.current?.click()}
          className={s.actionButton}
        >
          {isImporting ? "가져오는 중…" : "데이터 가져오기 (JSON 업로드)"}
        </button>
        {workspace && !canImport && (
          <p className={s.note}>
            이 가계는 조회 권한만 있어 데이터를 가져올 수 없어요. 가계 관리자와
            구성원만 가져올 수 있어요.
          </p>
        )}
        {importMessage && (
          <div
            role={importFailed ? "alert" : "status"}
            className={importFailed ? s.error : s.success}
          >
            <p className={importResult ? s.summary : undefined}>
              {importMessage}
            </p>
            {importResult && (
              <ul className={s.details}>
                {importResultDetails(importResult).map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
