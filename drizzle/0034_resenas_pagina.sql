CREATE TABLE "resenas_pagina" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"barberia_id" uuid NOT NULL,
	"nombre" text NOT NULL,
	"comentario" text NOT NULL,
	"estado" text DEFAULT 'pendiente' NOT NULL,
	"origen" text DEFAULT '' NOT NULL,
	"revisada_por" uuid,
	"revisada_en" timestamp with time zone,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "resenas_pagina" ADD CONSTRAINT "resenas_pagina_barberia_id_barberias_id_fk" FOREIGN KEY ("barberia_id") REFERENCES "public"."barberias"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resenas_pagina" ADD CONSTRAINT "resenas_pagina_revisada_por_usuarios_id_fk" FOREIGN KEY ("revisada_por") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "resenas_pagina_barberia_idx" ON "resenas_pagina" USING btree ("barberia_id","estado","creado_en");--> statement-breakpoint
ALTER TABLE "resenas_pagina" ENABLE ROW LEVEL SECURITY;