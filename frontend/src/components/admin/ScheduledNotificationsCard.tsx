"use client";

import { useCallback, useEffect, useState } from "react";
import { Clock, Edit3, Plus, Send, Trash2, X } from "lucide-react";
import { ClampedText } from "@/components/ui/ClampedText";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { formatVnDateTime } from "@/lib/format";

export interface ScheduledNotificationItem {
  id: number;
  name: string;
  send_hour_vn: number;
  send_minute_vn: number;
  title: string;
  body: string;
  send_telegram: boolean;
  publish_in_app: boolean;
  is_active: boolean;
  last_sent_slot: string | null;
  last_sent_at: string | null;
  last_sent_count: number;
}

interface Props {
  getAuthHeaders: () => HeadersInit;
  showToast: (msg: string) => void;
}

export function ScheduledNotificationsCard({ getAuthHeaders, showToast }: Props) {
  const [schedules, setSchedules] = useState<ScheduledNotificationItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ScheduledNotificationItem | null>(null);

  // Create / Edit Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [hourVn, setHourVn] = useState("8");
  const [minuteVn, setMinuteVn] = useState("0");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [sendTelegram, setSendTelegram] = useState(true);
  const [publishInApp, setPublishInApp] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const loadSchedules = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await fetch("/api/admin/scheduled-notifications", {
        headers: getAuthHeaders(),
        cache: "no-store",
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        schedules?: ScheduledNotificationItem[];
      } | null;
      if (res.ok && json?.success && Array.isArray(json.schedules)) {
        setSchedules(json.schedules);
      }
    } catch {
      // ignore transient error
    } finally {
      setIsLoading(false);
    }
  }, [getAuthHeaders]);

  useEffect(() => {
    void loadSchedules();
  }, [loadSchedules]);

  const openCreateModal = () => {
    setEditingId(null);
    setName("");
    setHourVn("8");
    setMinuteVn("0");
    setTitle("");
    setBody("");
    setSendTelegram(true);
    setPublishInApp(false);
    setIsModalOpen(true);
  };

  const openEditModal = (item: ScheduledNotificationItem) => {
    setEditingId(item.id);
    setName(item.name);
    setHourVn(String(item.send_hour_vn));
    setMinuteVn(String(item.send_minute_vn));
    setTitle(item.title);
    setBody(item.body);
    setSendTelegram(item.send_telegram);
    setPublishInApp(item.publish_in_app);
    setIsModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !body.trim()) {
      showToast("Vui lòng nhập Tiêu đề và Nội dung thông báo");
      return;
    }
    setIsSaving(true);
    try {
      const method = editingId ? "PATCH" : "POST";
      const payload = {
        ...(editingId ? { id: editingId } : {}),
        name: name.trim() || undefined,
        sendHourVn: Number(hourVn || 8),
        sendMinuteVn: Number(minuteVn || 0),
        title: title.trim(),
        body: body.trim(),
        sendTelegram,
        publishInApp,
      };
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        ...(getAuthHeaders() as Record<string, string>),
      };
      const res = await fetch("/api/admin/scheduled-notifications", {
        method,
        headers,
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
      } | null;
      if (res.ok && json?.success) {
        showToast(json.message || "Đã lưu lịch thông báo!");
        setIsModalOpen(false);
        await loadSchedules();
      } else {
        showToast(json?.message || "Không thể lưu lịch thông báo");
      }
    } catch {
      showToast("Lỗi kết nối khi lưu lịch thông báo");
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleActive = async (item: ScheduledNotificationItem) => {
    setBusyId(item.id);
    try {
      const res = await fetch("/api/admin/scheduled-notifications", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...(getAuthHeaders() as Record<string, string>),
        },
        body: JSON.stringify({ id: item.id, isActive: !item.is_active }),
      });
      if (res.ok) {
        setSchedules((prev) =>
          prev.map((s) => (s.id === item.id ? { ...s, is_active: !item.is_active } : s))
        );
        showToast(!item.is_active ? `Đã BẬT lịch "${item.name}"` : `Đã TẮT lịch "${item.name}"`);
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleTestAdmin = async (item: ScheduledNotificationItem) => {
    setBusyId(item.id);
    try {
      const res = await fetch("/api/admin/scheduled-notifications", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(getAuthHeaders() as Record<string, string>),
        },
        body: JSON.stringify({ action: "test_admin", id: item.id }),
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
      } | null;
      showToast(json?.message || (res.ok ? "Đã gửi xem thử về Telegram Admin!" : "Gửi thử thất bại"));
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const item = deleteTarget;
    setBusyId(item.id);
    try {
      const res = await fetch(`/api/admin/scheduled-notifications?id=${item.id}`, {
        method: "DELETE",
        headers: getAuthHeaders(),
      });
      if (res.ok) {
        setSchedules((prev) => prev.filter((s) => s.id !== item.id));
        showToast("Đã xóa lịch thông báo!");
      }
    } finally {
      setBusyId(null);
      setDeleteTarget(null);
    }
  };

  return (
    <div className="panel-card" style={{ gap: 14 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 10,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div
            style={{
              width: 36,
              height: 36,
              borderRadius: 10,
              background: "rgba(56, 189, 248, 0.14)",
              border: "1px solid rgba(56, 189, 248, 0.3)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "#38bdf8",
              flexShrink: 0,
            }}
          >
            <Clock size={17} />
          </div>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <h3 style={{ fontSize: 15, fontWeight: 800, margin: 0 }}>
                Lịch bắn thông báo tự động (Giờ Việt Nam)
              </h3>
              <span className="pill-tag" style={{ fontSize: 11 }}>
                {schedules.filter((s) => s.is_active).length}/{schedules.length} đang bật
              </span>
            </div>
            <p style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 2 }}>
              Sẵn 2 mẫu đậm chất Quan họ Kinh Bắc lúc <strong>08:00</strong> &amp; <strong>15:00</strong>. Endpoint cron:{" "}
              <code style={{ fontSize: 11, color: "#7dd3fc" }}>/api/cron/scheduled-notifications</code>
            </p>
          </div>
        </div>

        <button
          type="button"
          className="btn-secondary"
          style={{ width: "auto", height: 36, padding: "0 14px", fontSize: 12.5 }}
          onClick={openCreateModal}
        >
          <Plus size={14} /> Thêm lịch hẹn giờ
        </button>
      </div>

      {isLoading && schedules.length === 0 ? (
        <div style={{ fontSize: 13, color: "var(--text-muted)", padding: "8px 0" }}>
          Đang tải danh sách lịch hẹn giờ...
        </div>
      ) : (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))",
            gap: 12,
          }}
        >
          {schedules.map((item) => {
            const hh = String(item.send_hour_vn).padStart(2, "0");
            const mm = String(item.send_minute_vn).padStart(2, "0");
            const isBusy = busyId === item.id;
            return (
              <div
                key={item.id}
                style={{
                  background: "rgba(255,255,255,0.025)",
                  border: item.is_active
                    ? "1px solid rgba(34, 197, 94, 0.25)"
                    : "1px solid rgba(255,255,255,0.08)",
                  borderRadius: 14,
                  padding: "14px 16px",
                  display: "flex",
                  flexDirection: "column",
                  gap: 10,
                  opacity: item.is_active ? 1 : 0.72,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <span
                      className={`status-chip ${item.is_active ? "tone-success" : "tone-neutral"}`}
                      style={{ fontFamily: "var(--font-mono)", fontWeight: 700, fontSize: 11.5 }}
                    >
                      {hh}:{mm} hàng ngày
                    </span>
                    {item.send_telegram && (
                      <span className="status-chip tone-info" style={{ fontSize: 10.5 }}>
                        Telegram
                      </span>
                    )}
                    {item.publish_in_app && (
                      <span className="status-chip tone-purple" style={{ fontSize: 10.5 }}>
                        Chuông App
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={item.is_active}
                    disabled={isBusy}
                    className={`ui-switch ${item.is_active ? "on" : ""}`}
                    onClick={() => handleToggleActive(item)}
                  />
                </div>

                <div>
                  <div style={{ fontSize: 14, fontWeight: 700, color: "var(--text-primary)" }}>
                    {item.title}
                  </div>
                  <div style={{ marginTop: 4 }}>
                    <ClampedText
                      text={item.body}
                      lines={3}
                      style={{ fontSize: 12.5, color: "var(--text-secondary)", whiteSpace: "pre-line" }}
                    />
                  </div>
                </div>

                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    flexWrap: "wrap",
                    gap: 8,
                    paddingTop: 8,
                    borderTop: "1px solid rgba(255,255,255,0.06)",
                  }}
                >
                  <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                    {item.last_sent_at
                      ? `Gửi gần nhất: ${formatVnDateTime(item.last_sent_at)} (${item.last_sent_count} khách)`
                      : "Chưa bắn lần nào"}
                  </span>

                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ width: "auto", height: 30, padding: "0 10px", fontSize: 11.5 }}
                      disabled={isBusy}
                      onClick={() => handleTestAdmin(item)}
                    >
                      <Send size={12} /> Gửi thử
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ width: "auto", height: 30, padding: "0 10px", fontSize: 11.5 }}
                      disabled={isBusy}
                      onClick={() => openEditModal(item)}
                    >
                      <Edit3 size={12} /> Sửa
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{
                        width: 30,
                        height: 30,
                        padding: 0,
                        borderColor: "rgba(239,68,68,0.3)",
                        color: "#fca5a5",
                      }}
                      disabled={isBusy}
                      aria-label="Xóa lịch"
                      onClick={() => setDeleteTarget(item)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Schedule Modal */}
      {isModalOpen && (
        <div
          className="web-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget && !isSaving) setIsModalOpen(false);
          }}
        >
          <form
            onSubmit={handleSave}
            style={{
              width: "100%",
              maxWidth: 580,
              maxHeight: "90vh",
              overflowY: "auto",
              background: "linear-gradient(180deg, #0f1914 0%, #0a120e 100%)",
              border: "1px solid rgba(34, 197, 94, 0.28)",
              borderRadius: 20,
              boxShadow: "0 24px 64px rgba(0, 0, 0, 0.72)",
              padding: "20px 22px",
              display: "flex",
              flexDirection: "column",
              gap: 14,
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "flex-start",
                justifyContent: "space-between",
                gap: 12,
                paddingBottom: 12,
                borderBottom: "1px solid rgba(255,255,255,0.08)",
              }}
            >
              <div>
                <h3 style={{ fontSize: 16, fontWeight: 800, margin: 0 }}>
                  {editingId ? "Chỉnh sửa Lịch Thông Báo" : "Thêm Lịch Thông Báo Định Kỳ"}
                </h3>
                <p style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 2 }}>
                  Tự động bắn đúng khung giờ Việt Nam (UTC+7), chống gửi trùng mỗi khung giờ
                </p>
              </div>
              <button
                type="button"
                onClick={() => !isSaving && setIsModalOpen(false)}
                aria-label="Đóng"
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 10,
                  border: "1px solid rgba(255,255,255,0.1)",
                  background: "rgba(255,255,255,0.04)",
                  color: "var(--text-secondary)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "pointer",
                }}
              >
                <X size={16} />
              </button>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr 1fr", gap: 10 }}>
              <div className="field">
                <label>Tên gợi nhớ</label>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="VD: Chào buổi sáng (08:00)"
                />
              </div>
              <div className="field">
                <label>Giờ VN (0–23)</label>
                <input
                  type="number"
                  min={0}
                  max={23}
                  value={hourVn}
                  onChange={(e) => setHourVn(e.target.value)}
                />
              </div>
              <div className="field">
                <label>Phút (0–59)</label>
                <input
                  type="number"
                  min={0}
                  max={59}
                  value={minuteVn}
                  onChange={(e) => setMinuteVn(e.target.value)}
                />
              </div>
            </div>

            <div className="field">
              <label>Tiêu đề thông báo *</label>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="VD: 🌿 Chào buổi sáng an lành — AI Kinh Bắc Store"
              />
            </div>

            <div className="field">
              <label>Nội dung thông báo *</label>
              <textarea
                rows={7}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="Nhập nội dung lời chúc & mời ghé Shop..."
              />
            </div>

            <div
              style={{
                background: "rgba(255,255,255,0.025)",
                border: "1px solid rgba(255,255,255,0.08)",
                borderRadius: 12,
                padding: "4px 14px",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "9px 0",
                  borderBottom: "1px solid rgba(255,255,255,0.06)",
                }}
              >
                <span style={{ fontSize: 13, fontWeight: 600 }}>
                  Bắn tin nhắn Telegram toàn bộ khách (kèm nút mở Shop)
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={sendTelegram}
                  className={`ui-switch ${sendTelegram ? "on" : ""}`}
                  onClick={() => setSendTelegram((v) => !v)}
                />
              </div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "9px 0",
                }}
              >
                <span style={{ fontSize: 13, fontWeight: 600 }}>
                  Đồng thời đăng lên Chuông Mini App &amp; Web
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={publishInApp}
                  className={`ui-switch ${publishInApp ? "on" : ""}`}
                  onClick={() => setPublishInApp((v) => !v)}
                />
              </div>
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, paddingTop: 4 }}>
              <button
                type="button"
                className="btn-secondary"
                style={{ width: "auto", height: 40, padding: "0 16px" }}
                disabled={isSaving}
                onClick={() => setIsModalOpen(false)}
              >
                Hủy
              </button>
              <button
                type="submit"
                className="btn-primary"
                style={{ width: "auto", height: 40, padding: "0 20px" }}
                disabled={isSaving}
              >
                {isSaving ? "Đang lưu..." : editingId ? "Lưu thay đổi" : "Tạo lịch hẹn giờ"}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Xóa lịch thông báo định kỳ?"
        description={
          deleteTarget
            ? `Bạn có chắc muốn xóa lịch "${deleteTarget.name}" (${String(
                deleteTarget.send_hour_vn
              ).padStart(2, "0")}:${String(deleteTarget.send_minute_vn).padStart(2, "0")} hàng ngày)?`
            : undefined
        }
        confirmLabel="Xóa lịch"
        tone="danger"
        isLoading={deleteTarget ? busyId === deleteTarget.id : false}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
