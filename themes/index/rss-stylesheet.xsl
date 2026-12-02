<?xml version="1.0" encoding="UTF-8"?>
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:output method="html" encoding="UTF-8" indent="yes"/>
  <xsl:template match="/">
    <html lang="en">
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1"/>
        <title><xsl:value-of select="rss/channel/title"/></title>
        <style>
          :root {
            --paper: oklch(97.5% 0.005 90);
            --paper-2: oklch(94.2% 0.006 90);
            --ink: oklch(19% 0.022 266);
            --muted: oklch(47% 0.016 266);
            --rule: oklch(87.5% 0.008 90);
          }
          html { background: var(--paper); color: var(--ink); font-family: ui-sans-serif, system-ui, sans-serif; line-height: 1.55; }
          body { margin: 0 auto; padding: 2.5rem 1.25rem; max-width: 46rem; }
          h1 { font-size: 1.75rem; line-height: 1.1; margin: 0 0 0.25rem; }
          .sub { color: var(--muted); margin: 0 0 2rem; font-size: 0.9rem; }
          .item { border-top: 1px solid var(--rule); padding: 1rem 0; }
          .item h2 { font-size: 1.1rem; margin: 0 0 0.25rem; }
          .item time, .item .meta { color: var(--muted); font-size: 0.85rem; }
          a { color: var(--ink); }
          a:hover { color: var(--muted); }
        </style>
      </head>
      <body>
        <h1><xsl:value-of select="rss/channel/title"/></h1>
        <p class="sub">
          <xsl:value-of select="rss/channel/description"/>
        </p>
        <xsl:for-each select="rss/channel/item">
          <article class="item">
            <h2>
              <xsl:choose>
                <xsl:when test="link">
                  <a href="{link}"><xsl:value-of select="title"/></a>
                </xsl:when>
                <xsl:otherwise>
                  <xsl:value-of select="title"/>
                </xsl:otherwise>
              </xsl:choose>
            </h2>
            <p class="meta">
              <time datetime="{pubDate}"><xsl:value-of select="pubDate"/></time>
            </p>
            <xsl:if test="description">
              <p><xsl:value-of select="description"/></p>
            </xsl:if>
          </article>
        </xsl:for-each>
      </body>
    </html>
  </xsl:template>
</xsl:stylesheet>
