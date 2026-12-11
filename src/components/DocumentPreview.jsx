import { useEffect, useState } from "react";
import { FileText } from "lucide-react";
import "./DocumentPreview.css";

export default function DocumentPreview({ file, contentType }) {
  const [url, setUrl] = useState("");

  useEffect(() => {
    const previewFile = file.type === contentType ? file : new Blob([file], { type: contentType });
    const previewUrl = URL.createObjectURL(previewFile);
    setUrl(previewUrl);
    return () => URL.revokeObjectURL(previewUrl);
  }, [file, contentType]);

  return <section className={contentType === "application/pdf" ? "fk-document-preview fk-document-preview--pdf" : "fk-document-preview"} aria-label="Document preview">
    <p>{file.name}</p>
    {url && (contentType === "application/pdf" ? <>
      <iframe title="PDF preview" src={url} />
      <a className="fk-document-file fk-pdf-preview-action" href={url} target="_blank" rel="noopener noreferrer">
        <FileText size={18} aria-hidden="true" /> Open PDF preview
      </a>
    </> : <img src={url} alt="Preview of selected document" />)}
  </section>;
}
