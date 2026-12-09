"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";

interface PaginationProps {
  page: number;
  pageSize: number;
  totalItems: number;
  onPageChange: (page: number) => void;
  /** Đơn vị hiển thị, vd: "đơn", "thông báo" */
  unitLabel?: string;
}

function buildPageList(page: number, totalPages: number): Array<number | "..."> {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const pages: Array<number | "..."> = [1];
  const start = Math.max(2, page - 1);
  const end = Math.min(totalPages - 1, page + 1);
  if (start > 2) pages.push("...");
  for (let i = start; i <= end; i++) pages.push(i);
  if (end < totalPages - 1) pages.push("...");
  pages.push(totalPages);
  return pages;
}

export function Pagination({
  page,
  pageSize,
  totalItems,
  onPageChange,
  unitLabel = "bản ghi",
}: PaginationProps) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  if (totalItems <= pageSize) return null;

  const current = Math.min(Math.max(1, page), totalPages);
  const from = (current - 1) * pageSize + 1;
  const to = Math.min(current * pageSize, totalItems);

  const go = (p: number) => {
    const next = Math.min(Math.max(1, p), totalPages);
    if (next !== current) onPageChange(next);
  };

  return (
    <nav className="pagination" aria-label="Phân trang">
      <span className="pagination-info">
        {from}–{to} / {totalItems} {unitLabel}
      </span>
      <div className="pagination-controls">
        <button
          type="button"
          className="pagination-btn"
          disabled={current <= 1}
          onClick={() => go(current - 1)}
          aria-label="Trang trước"
        >
          <ChevronLeft size={15} />
        </button>
        {buildPageList(current, totalPages).map((p, idx) =>
          p === "..." ? (
            <span key={`gap-${idx}`} className="pagination-gap">
              …
            </span>
          ) : (
            <button
              key={p}
              type="button"
              className={`pagination-btn ${p === current ? "active" : ""}`}
              onClick={() => go(p)}
              aria-current={p === current ? "page" : undefined}
            >
              {p}
            </button>
          )
        )}
        <button
          type="button"
          className="pagination-btn"
          disabled={current >= totalPages}
          onClick={() => go(current + 1)}
          aria-label="Trang sau"
        >
          <ChevronRight size={15} />
        </button>
      </div>
    </nav>
  );
}
