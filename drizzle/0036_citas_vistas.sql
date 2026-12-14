CREATE TABLE "citas_vistas" (
	"usuario_id" uuid NOT NULL,
	"cita_id" uuid NOT NULL,
	"vista_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "citas_vistas_usuario_id_cita_id_pk" PRIMARY KEY("usuario_id","cita_id")
);
--> statement-breakpoint
ALTER TABLE "citas_vistas" ADD CONSTRAINT "citas_vistas_usuario_id_usuarios_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuarios"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "citas_vistas" ADD CONSTRAINT "citas_vistas_cita_id_citas_id_fk" FOREIGN KEY ("cita_id") REFERENCES "public"."citas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "citas_vistas" ENABLE ROW LEVEL SECURITY;