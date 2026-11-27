"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Bookmark, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { buildBookmarklet } from "@/lib/bookmarklet";

export function BookmarkletCard() {
  const linkRef = useRef<HTMLAnchorElement>(null);
  const [code, setCode] = useState("");
  const [origin, setOrigin] = useState("");

  useEffect(() => {
    // Usa a origem atual: funciona tanto em localhost quanto no domínio da Vercel.
    const c = buildBookmarklet(window.location.origin);
    setCode(c);
    setOrigin(window.location.origin);
    // O React bloqueia "javascript:" em href; definimos direto no DOM.
    linkRef.current?.setAttribute("href", c);
  }, []);

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(code);
      toast.success("Código do favorito copiado");
    } catch {
      toast.error("Não foi possível copiar");
    }
  }

  return (
    <Card className="mt-6">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Bookmark className="h-5 w-5" /> Botão &quot;Enviar para curadoria&quot;
        </CardTitle>
        <CardDescription>
          Um favorito no navegador que traz título, preços e imagem do produto da Shopee que você está vendo para o
          formulário de oferta. Não usa robô nem guarda senha.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <div className="flex flex-wrap items-center gap-3">
          <a
            ref={linkRef}
            onClick={(e) => {
              e.preventDefault();
              toast.info("Arraste o botão para a barra de favoritos (não clique aqui).");
            }}
            className="inline-flex cursor-grab items-center gap-2 rounded-md bg-primary px-4 py-2 font-medium text-primary-foreground shadow active:cursor-grabbing"
          >
            <Bookmark className="h-4 w-4" /> Enviar para curadoria
          </a>
          <span className="text-muted-foreground">← arraste para a barra de favoritos</span>
        </div>

        <ol className="list-decimal space-y-1.5 pl-5 text-muted-foreground">
          <li>
            Mostre a barra de favoritos (<kbd className="rounded border px-1">Ctrl</kbd>+
            <kbd className="rounded border px-1">Shift</kbd>+<kbd className="rounded border px-1">B</kbd>) e arraste o
            botão laranja para ela.
          </li>
          <li>Abra um produto na Shopee (shopee.com.br) e clique no favorito.</li>
          <li>
            O app abre numa nova aba com o formulário preenchido, e a URL do produto fica copiada para você gerar o link
            de afiliado no portal.
          </li>
          <li>Cole o link de afiliado, confira os preços e salve. O Gemini escreve o texto.</li>
        </ol>

        <div className="rounded-md border bg-muted/50 p-3 text-muted-foreground">
          <p>
            Não conseguiu arrastar? Crie um favorito qualquer, edite-o e cole este código no campo <b>URL</b>:
          </p>
          <Button type="button" size="sm" variant="outline" className="mt-2" onClick={copyCode} disabled={!code}>
            <Copy /> Copiar código do favorito
          </Button>
        </div>

        <p className="text-xs text-muted-foreground">
          O favorito aponta para este endereço ({origin}). Se o
          app mudar de endereço (por exemplo, ao publicar na Vercel), arraste o botão de novo a partir de lá.
        </p>
      </CardContent>
    </Card>
  );
}
