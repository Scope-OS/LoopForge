package httpapi

import (
	"io"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
)

const maxBridgeInboundBytes = 256 << 10

func isBotBridgeInboundPath(path string) bool {
	rest, ok := strings.CutPrefix(path, "/api/bot-bridges/")
	if !ok {
		return false
	}
	id, ok := strings.CutSuffix(rest, "/inbound")
	return ok && id != "" && !strings.Contains(id, "/")
}

func (h *notificationHandlers) bridgeInbound(c *gin.Context) {
	if h == nil || h.service == nil || h.service.Interactions == nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{"error": "bridge service unavailable"})
		return
	}
	rawBody, err := io.ReadAll(io.LimitReader(c.Request.Body, maxBridgeInboundBytes+1))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "failed to read request body"})
		return
	}
	if len(rawBody) > maxBridgeInboundBytes {
		c.JSON(http.StatusRequestEntityTooLarge, gin.H{"error": "request body exceeds 256 KB"})
		return
	}
	res, status, err := h.service.Interactions.HandleBridgeInbound(
		c.Request.Context(),
		c.Param("id"),
		rawBody,
		c.GetHeader("X-LoopForge-Timestamp"),
		c.GetHeader("X-LoopForge-Signature"),
	)
	if err != nil {
		c.JSON(status, gin.H{"error": err.Error()})
		return
	}
	c.JSON(status, res)
}
