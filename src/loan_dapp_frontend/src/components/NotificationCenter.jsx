import React, { useState, useEffect } from 'react';
import { getActor } from '../services/actor';

const NotificationCenter = () => {
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [activeCategory, setActiveCategory] = useState('all');

  const categories = [
    { id: 'all', label: 'All', icon: '📬' },
    { id: 'borrower', label: 'Borrower', icon: '👤' },
    { id: 'lender', label: 'Lender', icon: '🤝' },
    { id: 'system', label: 'System', icon: '⚙️' }
  ];

  const loadNotifications = async () => {
    const actor = getActor();
    if (!actor) return;
    
    setLoading(true);
    try {
      const notifs = await actor.getNotifications();
      const count = await actor.getUnreadNotificationCount();
      
      setNotifications(notifs || []);
      setUnreadCount(Number(count));
    } catch (error) {
      console.error('Error loading notifications:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadNotifications();
    // Poll every 30 seconds for new notifications
    const interval = setInterval(loadNotifications, 30000);
    return () => clearInterval(interval);
  }, []);

  const markAsRead = async (notificationId) => {
    const actor = getActor();
    if (!actor) return;
    
    try {
      await actor.markNotificationAsRead(notificationId);
      await loadNotifications();
    } catch (error) {
      console.error('Error marking notification as read:', error);
    }
  };

  const markAllAsRead = async () => {
    const actor = getActor();
    if (!actor) return;
    
    try {
      await actor.markAllNotificationsAsRead();
      await loadNotifications();
    } catch (error) {
      console.error('Error marking all as read:', error);
    }
  };

  const handleNotificationClick = (notification) => {
    markAsRead(notification.id);
    
    // Navigate to related content if available
    if (notification.actionUrl && notification.actionUrl[0]) {
      window.location.hash = notification.actionUrl[0];
    } else if (notification.relatedLoanId && notification.relatedLoanId[0]) {
      window.location.hash = `#loan/${notification.relatedLoanId[0]}`;
    }
    
    setIsOpen(false);
  };

  const filteredNotifications = activeCategory === 'all' 
    ? notifications 
    : notifications.filter(n => n.category === activeCategory);

  const getNotificationIcon = (type) => {
    const iconMap = {
      'loan_funded': '💰',
      'loan_request_received': '📩',
      'repayment_submitted': '💵',
      'repayment_confirmed': '✅',
      'repayment_rejected': '❌',
      'repayment_disputed': '⚠️',
      'payment_due_soon': '⏰',
      'payment_due_today': '🔔',
      'payment_overdue': '🚨',
      'loan_completed': '🎉',
      'loan_defaulted': '⚠️',
      'badge_earned': '🏆',
      'credit_score_updated': '📊'
    };
    return iconMap[type] || '📬';
  };

  return (
    <div style={{ position: 'relative' }}>
      {/* Bell Icon Button */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        style={{
          position: 'relative',
          width: '48px',
          height: '48px',
          borderRadius: '50%',
          border: 'none',
          background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
          color: 'white',
          fontSize: '1.5rem',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          transition: 'all 0.3s',
          boxShadow: '0 4px 12px rgba(102, 126, 234, 0.4)'
        }}
        onMouseOver={(e) => {
          e.currentTarget.style.transform = 'scale(1.1)';
          e.currentTarget.style.boxShadow = '0 6px 16px rgba(102, 126, 234, 0.6)';
        }}
        onMouseOut={(e) => {
          e.currentTarget.style.transform = 'scale(1)';
          e.currentTarget.style.boxShadow = '0 4px 12px rgba(102, 126, 234, 0.4)';
        }}
      >
        🔔
        {unreadCount > 0 && (
          <span style={{
            position: 'absolute',
            top: '-4px',
            right: '-4px',
            background: '#f87171',
            color: 'white',
            borderRadius: '50%',
            width: '24px',
            height: '24px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '0.75rem',
            fontWeight: 'bold',
            border: '2px solid #1a202c',
            boxShadow: '0 2px 8px rgba(248, 113, 113, 0.6)'
          }}>
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {/* Dropdown Panel */}
      {isOpen && (
        <>
          {/* Backdrop */}
          <div 
            onClick={() => setIsOpen(false)}
            style={{
              position: 'fixed',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              background: 'rgba(0, 0, 0, 0.3)',
              zIndex: 999
            }}
          />

          {/* Notification Panel */}
          <div style={{
            position: 'absolute',
            top: '60px',
            right: 0,
            width: '400px',
            maxHeight: '600px',
            background: '#2d3748',
            borderRadius: '12px',
            boxShadow: '0 10px 40px rgba(0, 0, 0, 0.5)',
            zIndex: 1000,
            overflow: 'hidden',
            border: '2px solid #4a5568'
          }}>
            {/* Header */}
            <div style={{
              padding: '20px',
              background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
              color: 'white',
              borderBottom: '2px solid #4a5568'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                <h3 style={{ margin: 0, fontSize: '1.25rem', fontWeight: '700' }}>
                  🔔 Notifications
                </h3>
                {unreadCount > 0 && (
                  <button
                    onClick={markAllAsRead}
                    style={{
                      padding: '6px 12px',
                      borderRadius: '6px',
                      border: 'none',
                      background: 'rgba(255, 255, 255, 0.2)',
                      color: 'white',
                      fontSize: '0.85rem',
                      fontWeight: '600',
                      cursor: 'pointer',
                      transition: 'all 0.2s'
                    }}
                    onMouseOver={(e) => e.target.style.background = 'rgba(255, 255, 255, 0.3)'}
                    onMouseOut={(e) => e.target.style.background = 'rgba(255, 255, 255, 0.2)'}
                  >
                    Mark all as read
                  </button>
                )}
              </div>

              {/* Category Tabs */}
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                {categories.map(cat => (
                  <button
                    key={cat.id}
                    onClick={() => setActiveCategory(cat.id)}
                    style={{
                      padding: '6px 12px',
                      borderRadius: '20px',
                      border: 'none',
                      background: activeCategory === cat.id ? 'rgba(255, 255, 255, 0.3)' : 'rgba(255, 255, 255, 0.1)',
                      color: 'white',
                      fontSize: '0.85rem',
                      fontWeight: '600',
                      cursor: 'pointer',
                      transition: 'all 0.2s'
                    }}
                  >
                    {cat.icon} {cat.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Notifications List */}
            <div style={{
              maxHeight: '500px',
              overflowY: 'auto',
              padding: '12px'
            }}>
              {loading ? (
                <div style={{ textAlign: 'center', padding: '40px', color: '#a0aec0' }}>
                  <div style={{ fontSize: '2rem', marginBottom: '8px' }}>⏳</div>
                  Loading...
                </div>
              ) : filteredNotifications.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '40px', color: '#a0aec0' }}>
                  <div style={{ fontSize: '3rem', marginBottom: '12px' }}>📭</div>
                  <div style={{ fontSize: '1rem' }}>No notifications</div>
                </div>
              ) : (
                filteredNotifications.map(notification => (
                  <div
                    key={notification.id}
                    onClick={() => handleNotificationClick(notification)}
                    style={{
                      padding: '16px',
                      marginBottom: '8px',
                      background: notification.isRead ? 'rgba(255, 255, 255, 0.03)' : 'rgba(102, 126, 234, 0.1)',
                      border: notification.isRead ? '1px solid #4a5568' : '2px solid #667eea',
                      borderRadius: '8px',
                      cursor: 'pointer',
                      transition: 'all 0.2s',
                      position: 'relative'
                    }}
                    onMouseOver={(e) => {
                      e.currentTarget.style.background = notification.isRead ? 'rgba(255, 255, 255, 0.08)' : 'rgba(102, 126, 234, 0.2)';
                      e.currentTarget.style.transform = 'translateX(4px)';
                    }}
                    onMouseOut={(e) => {
                      e.currentTarget.style.background = notification.isRead ? 'rgba(255, 255, 255, 0.03)' : 'rgba(102, 126, 234, 0.1)';
                      e.currentTarget.style.transform = 'translateX(0)';
                    }}
                  >
                    {!notification.isRead && (
                      <div style={{
                        position: 'absolute',
                        top: '12px',
                        right: '12px',
                        width: '8px',
                        height: '8px',
                        borderRadius: '50%',
                        background: '#667eea',
                        boxShadow: '0 0 8px rgba(102, 126, 234, 0.8)'
                      }} />
                    )}

                    <div style={{ display: 'flex', alignItems: 'start', gap: '12px' }}>
                      <div style={{ fontSize: '1.5rem', flexShrink: 0 }}>
                        {getNotificationIcon(notification.type_)}
                      </div>
                      <div style={{ flex: 1 }}>
                        <div style={{ 
                          fontSize: '0.95rem', 
                          fontWeight: '600', 
                          color: 'white',
                          marginBottom: '4px'
                        }}>
                          {notification.title}
                        </div>
                        <div style={{ 
                          fontSize: '0.85rem', 
                          color: '#a0aec0',
                          lineHeight: '1.4',
                          marginBottom: '8px'
                        }}>
                          {notification.message}
                        </div>
                        <div style={{ 
                          fontSize: '0.75rem', 
                          color: '#718096'
                        }}>
                          {new Date(Number(notification.createdAt) / 1000000).toLocaleString()}
                        </div>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </>
      )}

      <style jsx>{`
        /* Custom scrollbar for notifications */
        div::-webkit-scrollbar {
          width: 8px;
        }
        div::-webkit-scrollbar-track {
          background: #1a202c;
          border-radius: 4px;
        }
        div::-webkit-scrollbar-thumb {
          background: #4a5568;
          border-radius: 4px;
        }
        div::-webkit-scrollbar-thumb:hover {
          background: #718096;
        }
      `}</style>
    </div>
  );
};

export default NotificationCenter;
