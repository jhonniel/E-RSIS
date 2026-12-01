import { useEffect } from "react"

export function useDocumentTitle(title: string) {
  useEffect(() => {
    document.title = title === "E-RSIS" ? title : `${title} · E-RSIS`
  }, [title])
}
