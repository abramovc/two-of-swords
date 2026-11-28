import "server-only";

import {
  Body,
  Container,
  Head,
  Html,
  Img,
  Link,
  Preview,
  Section,
  Text,
} from "@react-email/components";

import {
  buildOperationalEmailContent,
  type OperationalEmailViewModel,
} from "@/lib/email/operational";

const palette = {
  border: "#e2e8f0",
  ink800: "#1e293b",
  ink900: "#0f172a",
  slate400: "#94a3b8",
  slate500: "#64748b",
  surface: "#ffffff",
  surfaceMuted: "#f8fafc",
  teal: "#0f766e",
  tealTint: "#f0fdfa",
};

const serifStack = "Georgia, 'Times New Roman', Times, serif";
const sansStack =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const monoStack = "'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace";

export function PanelOperationalEmail({
  logoUrl,
  viewModel,
}: {
  logoUrl?: string | null;
  viewModel: OperationalEmailViewModel;
}) {
  const content = buildOperationalEmailContent(viewModel);

  return (
    <Html lang="en">
      <Head />
      <Preview>{content.preheader}</Preview>
      <Body
        style={{
          backgroundColor: palette.surfaceMuted,
          fontFamily: sansStack,
          margin: 0,
          padding: 0,
        }}
      >
        <Container
          style={{
            margin: "0 auto",
            maxWidth: "600px",
            padding: "32px 16px",
            width: "100%",
          }}
        >
          <Section style={{ padding: "0 4px 16px" }}>
            {logoUrl ? (
              <Img
                alt="Two of Swords"
                height="24"
                src={logoUrl}
                style={{ display: "block" }}
                width="130"
              />
            ) : (
              <Text
                style={{
                  color: "#16243C",
                  fontSize: 20,
                  fontWeight: 300,
                  lineHeight: "20px",
                  margin: 0,
                }}
              >
                Two of Swords
              </Text>
            )}
          </Section>

          <Section
            style={{
              backgroundColor: palette.surface,
              border: `1px solid ${palette.border}`,
              borderRadius: 12,
              overflow: "hidden",
              width: "100%",
            }}
          >
            <Section
              style={{
                backgroundColor: palette.tealTint,
                borderBottom: `1px solid ${palette.border}`,
                padding: "28px 24px 24px",
              }}
            >
              <Text
                style={{
                  color: palette.teal,
                  fontSize: 11,
                  fontWeight: 700,
                  letterSpacing: "1.6px",
                  lineHeight: "16px",
                  margin: "0 0 12px",
                  textTransform: "uppercase",
                }}
              >
                {content.eyebrow}
              </Text>
              <Text
                style={{
                  color: palette.ink900,
                  fontFamily: serifStack,
                  fontSize: 24,
                  fontWeight: 400,
                  lineHeight: "31px",
                  margin: "0 0 18px",
                }}
              >
                {content.headline}
              </Text>
              {content.merchant ? (
                <Text
                  style={{
                    color: palette.ink900,
                    fontSize: 16,
                    fontWeight: 700,
                    lineHeight: "22px",
                    margin: "0 0 4px",
                  }}
                >
                  {content.merchant}
                </Text>
              ) : null}
              <Text
                style={{
                  color: palette.slate500,
                  fontSize: 14,
                  lineHeight: "21px",
                  margin: 0,
                }}
              >
                {content.context}
              </Text>
            </Section>

            <Section
              style={{
                borderBottom: `1px solid ${palette.border}`,
                padding: "24px",
              }}
            >
              <table role="presentation" style={{ borderCollapse: "separate" }}>
                <tbody>
                  <tr>
                    <td
                      style={{
                        backgroundColor: palette.teal,
                        borderRadius: 6,
                      }}
                    >
                      <Link
                        href={content.reviewUrl}
                        style={{
                          color: "#ffffff",
                          display: "inline-block",
                          fontSize: 14,
                          fontWeight: 600,
                          lineHeight: "14px",
                          padding: "12px 26px",
                          textDecoration: "none",
                        }}
                      >
                        {content.cta}
                      </Link>
                    </td>
                  </tr>
                </tbody>
              </table>
              <Text
                style={{
                  color: palette.slate500,
                  fontSize: 12,
                  lineHeight: "19px",
                  margin: "14px 0 0",
                }}
              >
                Opens in Two of Swords - or paste:
                <br />
                <span
                  style={{
                    color: palette.slate400,
                    fontFamily: monoStack,
                    wordBreak: "break-all",
                  }}
                >
                  {content.reviewUrl}
                </span>
              </Text>
            </Section>

            <Section style={{ padding: "8px 24px 20px" }}>
              <table
                cellPadding={0}
                cellSpacing={0}
                role="presentation"
                style={{ borderCollapse: "collapse", width: "100%" }}
                width="100%"
              >
                <tbody>
                  {content.rows.map((row, index) => {
                    const divider =
                      index === content.rows.length - 1
                        ? "none"
                        : `1px solid ${palette.border}`;

                    return (
                      <tr key={row.label}>
                        <td
                          style={{
                            borderBottom: divider,
                            color: palette.slate500,
                            fontSize: 13,
                            lineHeight: "18px",
                            padding: "12px 0",
                            verticalAlign: "top",
                            width: 120,
                          }}
                        >
                          {row.label}
                        </td>
                        <td
                          style={{
                            borderBottom: divider,
                            color: palette.ink800,
                            fontFamily: row.mono ? monoStack : sansStack,
                            fontSize: 13,
                            fontWeight: 600,
                            lineHeight: "18px",
                            overflowWrap: "anywhere",
                            padding: "12px 0",
                            textAlign: "right",
                            verticalAlign: "top",
                            wordBreak: "break-word",
                          }}
                        >
                          {row.value}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </Section>
          </Section>

          <Section style={{ padding: "20px 8px 0" }}>
            {content.footerLines.map((line) => (
              <Text
                key={line}
                style={{
                  color: palette.slate400,
                  fontSize: 12,
                  lineHeight: "19px",
                  margin: 0,
                }}
              >
                {line}
              </Text>
            ))}
          </Section>
        </Container>
      </Body>
    </Html>
  );
}
