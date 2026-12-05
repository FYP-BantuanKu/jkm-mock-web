import { useEffect, useRef, useState } from "react";
import {
  ApiError,
  getSupportingDocumentAccess,
} from "../services/applicationService";

type DocumentAccessErrorState = {
  documentId: string;
  message: string;
};

type ActiveDocumentRequest = {
  controller: AbortController;
  documentWindow: Window;
};

export default function useSupportingDocumentAccess(
    applicationId: string
) {
  const [loadingDocumentId, setLoadingDocumentId] =
      useState<string | null>(null);

  const [error, setError] =
      useState<DocumentAccessErrorState | null>(null);

  const activeRequestRef =
      useRef<ActiveDocumentRequest | null>(null);

  // Cancel outstanding requests when the component unmounts
  useEffect(() => {
    return () => {
      const request = activeRequestRef.current;

      if (request) {
        request.controller.abort();

        if (!request.documentWindow.closed) {
          request.documentWindow.close();
        }

        activeRequestRef.current = null;
      }
    };
  }, []);

  // Request and open a supporting document
  const handleViewDocument = async (
      documentId: string
  ): Promise<void> => {
    if (activeRequestRef.current) {
      return;
    }

    setError(null);

    // Open the tab before awaiting the API response
    const documentWindow = window.open(
        "about:blank",
        "_blank"
    );

    if (!documentWindow) {
      setError({
        documentId,
        message:
            "Unable to open the document. Please allow pop-ups and try again.",
      });

      return;
    }

    const controller = new AbortController();

    const request: ActiveDocumentRequest = {
      controller,
      documentWindow,
    };

    activeRequestRef.current = request;
    setLoadingDocumentId(documentId);

    try {
      // Prevent the document tab from accessing the portal
      documentWindow.opener = null;

      documentWindow.document.title =
          "Opening Supporting Document";

      documentWindow.document.body.textContent =
          "Requesting secure document access...";

      const result = await getSupportingDocumentAccess(
          applicationId,
          documentId,
          controller.signal
      );

      if (controller.signal.aborted) {
        return;
      }

      if (documentWindow.closed) {
        setError({
          documentId,
          message:
              "The document tab was closed. Please try again.",
        });

        return;
      }

      // Validate the returned document and URL
      const signedUrl = new URL(result.signedUrl);

      if (
          result.documentId !== documentId ||
          signedUrl.protocol !== "https:" ||
          signedUrl.username ||
          signedUrl.password
      ) {
        throw new Error("Invalid document access response");
      }

      // Open the original document without storing the URL
      documentWindow.location.replace(
          signedUrl.toString()
      );

    } catch (requestError) {
      if (!documentWindow.closed) {
        documentWindow.close();
      }

      if (controller.signal.aborted) {
        return;
      }

      let message =
          "Unable to open the supporting document. Please try again.";

      if (requestError instanceof ApiError) {
        switch (requestError.status) {
          case 401:
            message =
                "Your session has expired. Please sign in again.";
            break;

          case 404:
            message =
                "This supporting document is unavailable.";
            break;

          case 422:
            message =
                "This document format is not supported.";
            break;

          case 429:
            message =
                "Too many document access requests. Please wait a minute before trying again.";
            break;

          case 503:
            message =
                "Document access is temporarily unavailable. Please try again later.";
            break;

          case 504:
            message =
                "The document access request timed out. Please try again.";
            break;
        }
      }

      setError({
        documentId,
        message,
      });

    } finally {
      if (activeRequestRef.current === request) {
        activeRequestRef.current = null;
        setLoadingDocumentId(null);
      }
    }
  };

  return {
    loadingDocumentId,
    isLoading: loadingDocumentId !== null,
    error,
    handleViewDocument,
  };
}
