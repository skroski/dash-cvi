
import React from 'react';
import { User } from 'lucide-react';
import UserAvatar from '@/components/shared/UserAvatar';
import { Card } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Conversation } from '@/types/chat';
import GroupInfoPanel from './GroupInfoPanel';
import PendenciasSection from '@/components/pendencias/PendenciasSection';
import TagPicker from '@/components/tags/TagPicker';
import TagBadge from '@/components/tags/TagBadge';
import { useTags } from '@/hooks/useTags';
import PetsSection from '@/components/pets/PetsSection';

interface ClientInfoPanelProps {
  selectedChat: string | null;
  selectedConversation: Conversation | undefined;
  onConversationUpdate?: () => void;
  updateConversationLocal?: (sessionId: string, data: Partial<Conversation>) => void;
}

const ClientInfoPanel = ({ selectedChat, selectedConversation, onConversationUpdate, updateConversationLocal }: ClientInfoPanelProps) => {
  const { tagsPorCliente, unassignTag } = useTags();
  const clientId = selectedConversation?.clientData?.id ?? null;
  const clientTags = clientId ? tagsPorCliente.get(clientId) || [] : [];

  if (!selectedChat) {
    return (
      <div className="flex h-full flex-col items-center justify-center text-muted-foreground">
        <User size={64} className="mb-4 opacity-50" />
        <h3 className="text-xl font-medium mb-2">Informações do Cliente</h3>
        <p className="text-sm text-center px-4">Selecione uma conversa para ver as informações do cliente</p>
      </div>
    );
  }

  // Grupos não têm cadastro de cliente/pet: mostra os dados do grupo via Uazapi
  if (selectedConversation?.isGroup) {
    return <GroupInfoPanel conversation={selectedConversation} />;
  }

  return (
    <div className="h-full flex flex-col">
      <div className="border-b p-6 text-center">
        <UserAvatar
          src={selectedConversation?.avatar}
          name={selectedConversation?.name}
          isGroup={selectedConversation?.isGroup}
          className="mx-auto mb-4 h-24 w-24"
        />
        <h2 className="text-xl font-semibold">{selectedConversation?.name}</h2>
        <p className="text-muted-foreground">{selectedConversation?.phone}</p>
      </div>
      
      <ScrollArea className="flex-1">
        <div className="p-4">
          <Tabs defaultValue="info">
            <TabsList className="grid w-full grid-cols-3">
              <TabsTrigger value="info">Informações</TabsTrigger>
              <TabsTrigger value="pet">Pet</TabsTrigger>
              <TabsTrigger value="pendencias">Pendências</TabsTrigger>
            </TabsList>

            <TabsContent value="info" className="mt-4 space-y-4">
              <Card className="p-4">
                <h3 className="mb-2 text-sm font-medium text-muted-foreground">Tags</h3>
                {clientId ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {clientTags.map(tag => (
                      <TagBadge
                        key={tag.id}
                        tag={tag}
                        onRemove={() => unassignTag.mutate({ clientId, tagId: tag.id })}
                      />
                    ))}
                    <TagPicker clientId={clientId} />
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">Cliente sem cadastro</p>
                )}
              </Card>

              <Card className="p-4">
                <h3 className="mb-2 text-sm font-medium text-muted-foreground">Email</h3>
                <p>{selectedConversation?.email}</p>
              </Card>
              
              <Card className="p-4">
                <h3 className="mb-2 text-sm font-medium text-muted-foreground">Telefone</h3>
                <p>{selectedConversation?.phone}</p>
              </Card>
              
              <Card className="p-4">
                <h3 className="mb-2 text-sm font-medium text-muted-foreground">Endereço</h3>
                <p>{selectedConversation?.address || 'Não informado'}</p>
              </Card>
              
              <Card className="p-4">
                <h3 className="mb-2 text-sm font-medium text-muted-foreground">Session ID</h3>
                <p className="text-xs break-all">{selectedConversation?.sessionId || 'Não informado'}</p>
              </Card>
            </TabsContent>
            
            <TabsContent value="pet" className="mt-4 space-y-4">
              {clientId ? (
                <PetsSection
                  tutorId={Number(clientId)}
                  tutorNome={selectedConversation?.name}
                  tutorTelefone={selectedConversation?.phone}
                  onAlterado={onConversationUpdate}
                  compacto
                />
              ) : (
                <Card className="p-4">
                  <p className="text-sm text-muted-foreground">
                    Os pets aparecem aqui depois que o assistente ou a equipe criar o cadastro do tutor.
                  </p>
                </Card>
              )}
            </TabsContent>

            <TabsContent value="pendencias" className="mt-4">
              <PendenciasSection clientId={clientId} />
            </TabsContent>
          </Tabs>
        </div>
      </ScrollArea>
    </div>
  );
};

export default ClientInfoPanel;
