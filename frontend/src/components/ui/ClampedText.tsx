"use client";

import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";

interface ClampedTextProps {
  text: string;
  /** Số dòng tối đa khi thu gọn */
  lines?: number;
  style?: CSSProperties;
}

/**
 * Hiển thị tối đa `lines` dòng; nếu nội dung dài hơn sẽ có nút "Đọc thêm" / "Thu gọn".
 */
export function ClampedText({ text, lines = 3, style }: ClampedTextProps) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflowing, setOverflowing] = useState(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || expanded) return;
    const check = () => setOverflowing(el.scrollHeight - el.clientHeight > 1);
    check();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [text, lines, expanded]);

  const clampStyle: CSSProperties = expanded
    ? {}
    : {
        display: "-webkit-box",
        WebkitLineClamp: lines,
        WebkitBoxOrient: "vertical",
        overflow: "hidden",
      };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0, maxWidth: "100%" }}>
      <p
        ref={ref}
        style={{
          whiteSpace: "pre-line",
          overflowWrap: "anywhere",
          wordBreak: "break-word",
          minWidth: 0,
          maxWidth: "100%",
          ...style,
          ...clampStyle,
        }}
      >
        {text}
      </p>
      {(overflowing || expanded) && (
        <button
          type="button"
          className="read-more-btn"
          onClick={(e) => {
            e.stopPropagation();
            setExpanded((v) => !v);
          }}
        >
          {expanded ? "Thu gọn" : "Đọc thêm"}
        </button>
      )}
    </div>
  );
}
